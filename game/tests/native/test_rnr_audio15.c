/* Native scene audio and checkpoint replay. No game data required.
   Pass a private verified .rnrlib to also check the real opening and races. */
#include "rnr_audio.h"
#include "rnr_library.h"
#include "rnr_sound.h"
#include "sha256.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define CHECK(test) do { if (!(test)) { \
    fprintf(stderr, "audio frame %u line %d: %s\n", frame, __LINE__, #test); \
    exit(EXIT_FAILURE); \
} } while (0)

typedef struct {
    int16_t pairs[540][2];
    unsigned count;
} Output;

static JSV10_2Machine machine;
static unsigned frame;
static uint8_t store[RNR_LIBRARY_SIZE];
static uint8_t before[4096], after[4096], replay[4096];

static void write32(uint8_t *p, unsigned n) {
    for (unsigned i = 0; i < 4; ++i) p[i] = (uint8_t)(n >> (8*i));
}

static void synthetic(void) {
    /* Only the shape of the directory and uploads matters here. Give
       every voice one distinct note per song, then stop. */
    memcpy(store, "RNRLIB01", 8);
    write32(store + 8, 4);
    unsigned offset = 46;
    const unsigned rows[] = {0, 1, 1, 1, 0x10000, 0x10b49, 0x20b49,
                             RNR_LIBRARY_SIZE - offset - 0x10b49};
    for (unsigned i = 0; i < 8; ++i) write32(store + 12 + i*4, rows[i]);
    const unsigned sizes[] = {0xfc0, 0xc310, 0x451, 0xa00, 0xa00, 0xa00, 0xa00, 0xbf8};
    const unsigned addresses[] = {0x400, 0x3800, 0x1400};
    for (unsigned i = 0; i < 8; ++i) {
        uint8_t *p = store + offset;
        write32(p, sizes[i] | ((i < 3 ? addresses[i] : 0x2000u) << 16));
        if (i >= 3) {
            p[5] = 4;
            for (unsigned voice = 0; voice < 8; ++voice) {
                p[6 + 3*voice] = (uint8_t)(i + voice);
                p[7 + 3*voice] = 20;
                p[8 + 3*voice] = 0x80;
            }
        }
        if (i == 2) p[6 + 0x1a2] = 0x80;
        offset += 6 + sizes[i];
    }
}

static void verified_library(const char *path) {
    FILE *file = fopen(path, "rb");
    CHECK(file && fread(store, 1, sizeof store, file) == sizeof store);
    CHECK(fgetc(file) == EOF && !ferror(file));
    fclose(file);
    SHA256_CTX ctx;
    uint8_t digest[32];
    const uint8_t expected[32] = RNR_LIBRARY_DIGEST;
    sha256_init(&ctx);
    sha256_update(&ctx, store, sizeof store);
    sha256_final(&ctx, digest);
    CHECK(!memcmp(expected, digest, sizeof digest));
}

static void receive(void *context, int16_t left, int16_t right) {
    Output *out = context;
    CHECK(out->count < 540);
    out->pairs[out->count][0] = left;
    out->pairs[out->count++][1] = right;
}

static void boot(void) {
    CHECK(js_v10_2_power_on(&machine, store, JSV10_2_ROM_SIZE, NULL));
    CHECK(!rnr_audio_install(store, 0x2000, 0x1800, 1));
    CHECK(!rnr_audio_save(before, js_v10_2_apu_snapshot_size() - 1));
}

static void advance(Output *output) {
    js_v10_2_apu_set_sink(receive, output);
    uint8_t *phase = machine.wram + 0x1a60;
    if (frame <= 1045) {
        CHECK(rnr_sound_intro(&machine, frame));
    } else if (frame % 180 == 0) {
        CHECK(rnr_sound_install(store, 3 + (frame / 180) % 5, 0));
        CHECK(rnr_sound_tick(&machine, phase, 2, 1));
    } else {
        CHECK(rnr_sound_tick(&machine, phase, frame % 17 ? 0 : 1 + frame % 31, 2));
    }
    js_v10_2_apu_set_sink(NULL, NULL);
    CHECK(output->count == 533 || output->count == 534);
}

int main(int argc, char **argv) {
    if (argc == 2) verified_library(argv[1]);
    else synthetic();
    CHECK(rnr_library_init(store));
    boot();
    size_t size = js_v10_2_apu_snapshot_size();
    CHECK(size && size <= sizeof before);
    unsigned audible = 0;
    for (frame = 1; frame <= 3600; ++frame) {
        Output original = {0}, repeated = {0};
        uint8_t phase = machine.wram[0x1a60];
        uint64_t clock = machine.scheduler.master_clock;
        JSV10_2Apu status = machine.apu;
        CHECK(js_v10_2_apu_snapshot_save(&machine.apu, before, size));
        advance(&original);
        CHECK(rnr_audio_save(after, size));
        for (unsigned i = 0; i < original.count; ++i)
            audible += original.pairs[i][0] != 0 || original.pairs[i][1] != 0;

        /* Reject a wrong clock, truncated data and invalid song without
           damaging the state that was live before the attempted load. */
        CHECK(!rnr_audio_restore(before, size, clock + 1));
        CHECK(!rnr_audio_restore(before, size - 1, clock));
        memcpy(replay, before, size);
        write32(replay + 12, 8);
        CHECK(!rnr_audio_restore(replay, size, clock));
        CHECK(rnr_audio_save(replay, size) && !memcmp(replay, after, size));

        int cold = frame == 1 || frame == 1045 || frame % 17 == 0;
        if (cold) {
            js_v10_2_shutdown(&machine);
            boot();
            machine.apu = status;
            CHECK(js_v10_2_apu_snapshot_load(&machine.apu, before, size, NULL, 0));
        } else {
            CHECK(rnr_audio_restore(before, size, clock));
        }
        machine.wram[0x1a60] = phase;
        machine.scheduler.master_clock = clock;
        machine.frame_sequence = frame - 1;
        advance(&repeated);
        CHECK(original.count == repeated.count);
        CHECK(!memcmp(original.pairs, repeated.pairs, sizeof original.pairs));
        CHECK(rnr_audio_save(replay, size) && !memcmp(replay, after, size));
    }
    if (argc == 2) CHECK(audible > 1000000);
    printf("%u replayed frames, %u audible stereo pairs, %zu bytes per checkpoint\n",
           frame - 1, audible, size);
    js_v10_2_shutdown(&machine);
    return 0;
}
