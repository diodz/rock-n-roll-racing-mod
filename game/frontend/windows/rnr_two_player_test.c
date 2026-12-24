/* Deterministic two-player route, run with RNR_ROM or pass the ROM path.
   Append --mods after the path to verify circuit 2 at 75% speed. */
#include "rnr_app_core.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static uint32_t frame_digest(const RockNRollRacingRecomp *game) {
    const uint32_t *pixels = rnr_recomp_frame_bgra(game);
    uint32_t hash = 2166136261u;
    unsigned i;
    for (i = 0; i < RNR_RECOMP_FRAME_WIDTH * RNR_RECOMP_FRAME_HEIGHT; ++i) {
        unsigned shift;
        for (shift = 0; shift < 32; shift += 8) {
            hash ^= (uint8_t)(pixels[i] >> shift);
            hash *= 16777619u;
        }
    }
    return hash;
}

static int run_race(RockNRollRacingRecomp *game, int mods) {
    static const struct { unsigned frame; uint16_t p1, p2; } taps[] = {
        {1200, RNR_INPUT_START, 0}, {1350, RNR_INPUT_B, 0},
        {1450, RNR_INPUT_DOWN, 0}, {1500, RNR_INPUT_B, 0},
        {1650, RNR_INPUT_B, 0}, {2040, RNR_INPUT_B, 0},
        {2600, 0, RNR_INPUT_B}, {2900, RNR_INPUT_B, 0},
        {3500, 0, RNR_INPUT_B}, {4280, RNR_INPUT_B, 0},
        {4670, 0, RNR_INPUT_B}
    };
    unsigned f, assisted = 0;
    uint32_t grid = 0, race;
    if (mods && !rnr_recomp_set_mods(game, 2, 75)) return 1;
    for (f = 1; f <= 5500; ++f) {
        uint16_t p1 = 0, p2 = 0;
        unsigned i;
        for (i = 0; i < sizeof(taps) / sizeof(taps[0]); ++i) {
            if (f >= taps[i].frame && f < taps[i].frame + 2u) {
                p1 = taps[i].p1;
                p2 = taps[i].p2;
            }
        }
        if (f >= 5100) {
            p1 = RNR_INPUT_B;
            p2 = RNR_INPUT_B | RNR_INPUT_RIGHT;
        }
        /* Include both SNES directional pairs on separate ports for a few
           frames. Each should reproduce the neutral reference input. */
        if (f >= 5150 && f < 5180) {
            p1 |= RNR_INPUT_LEFT | RNR_INPUT_RIGHT;
            p2 |= RNR_INPUT_UP | RNR_INPUT_DOWN;
        }
        /* Drive P1 automatically throughout the race, leave P2 manual.
           Before the grid the same preference must leave every tap intact. */
        uint16_t pads[2] = {p1, p2};
        if (rnr_recomp_render_count(game)) {
            pads[0] ^= RNR_INPUT_B;
            ++assisted;
        }
        rnr_recomp_auto_gas(game, 1, pads, 2);
        if (pads[0] != p1 || pads[1] != p2) return 1;
        if (!rnr_recomp_advance_two_player(game, pads[0], pads[1], 1, NULL)) {
            fprintf(stderr, "FAIL frame %u: %s\n", f, rnr_recomp_last_error(game));
            return 1;
        }
        (void)rnr_recomp_audio_discard(game);
        if (f == 1100 || f == 1260) {
            const uint32_t *screen = rnr_recomp_frame_bgra(game);
            if (screen[61*RNR_RECOMP_FRAME_WIDTH+245] != 0xffffff00u ||
                screen[87*RNR_RECOMP_FRAME_WIDTH+227] != 0xffffff00u) {
                fprintf(stderr, "FAIL missing title numeral at frame %u\n", f);
                return 1;
            }
        }
        if (f == 5000) grid = frame_digest(game);
    }
    if (assisted < 400) return 1;
    race = frame_digest(game);
    printf("2P grid=%08X race=%08X instructions=%llu\n", grid, race,
           (unsigned long long)rnr_recomp_instruction_count(game));
    if (mods) return grid != 0xB975D1BFu || race != 0x40755117u;
    return grid != 0x465FE2C4u || race != 0x329CDA77u;
}

int main(int argc, char **argv) {
    const char *path = argc > 1 ? argv[1] : getenv("RNR_ROM");
    RockNRollRacingRecomp *game = NULL;
    static uint8_t rom[RNR_RECOMP_ROM_SIZE];
    char error[256] = {0};
    FILE *file;
    int result;
    if (argc > 3 || (argc == 3 && strcmp(argv[2], "--mods") != 0)) return 2;
    if (!path || !*path) return 77;
    file = fopen(path, "rb");
    if (!file || fread(rom, 1, sizeof(rom), file) != sizeof(rom) ||
        fgetc(file) != EOF || ferror(file)) {
        if (file) fclose(file);
        fputs("FAIL reading unheadered US cartridge\n", stderr);
        return 1;
    }
    fclose(file);
    if (!rnr_recomp_create(&game, rom, sizeof(rom), error, sizeof(error))) {
        fprintf(stderr, "FAIL loading cartridge: %s\n", error);
        return 1;
    }
    result = run_race(game, argc == 3);
    rnr_recomp_destroy(game);
    return result;
}
