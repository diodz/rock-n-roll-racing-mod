/* Only linked by the isolated diagnostic build. The read mask is outside
   game state, including snapshots. It never contains cartridge values. */
#include <emscripten/emscripten.h>
#include <string.h>
#include "rnr_rom_audit.h"
#include "rnr_raster.h"

static uint8_t reads[JSV10_2_ROM_SIZE];
/* Keep the first instruction that requested each data byte across all
   stages. The mask, unlike this index, resets at each stage boundary. */
static uint32_t readers[JSV10_2_ROM_SIZE];

void rnr_rom_reader(unsigned offset, uint32_t pc) {
    if (!readers[offset]) readers[offset] = pc;
}

EMSCRIPTEN_KEEPALIVE const uint32_t *rnr_rom_readers(void) {
    return readers;
}

void rnr_rom_mark(unsigned kind, unsigned offset, unsigned size) {
    if (offset >= sizeof reads || size > sizeof reads - offset) __builtin_trap();
    for (unsigned i = 0; i < size; i++) reads[offset+i] |= kind;
}

EMSCRIPTEN_KEEPALIVE const uint8_t *rnr_rom_audit(int clear) {
    if (clear) memset(reads, 0, sizeof reads);
    return reads;
}

/* Compare the decompressed layout before normalization and the finished
   maps before pickups clone strips. Never feed these back to the game. */
enum { PLANE = 114 * 192 };
static struct {
    uint8_t loaded, built, seed[10], pickup_seed[10], layout[0x4d3];
    uint8_t back[PLANE], front[PLANE];
} course;

void rnr_track_checkpoint(const JSV10_2Machine *m) {
    const uint8_t *ram = m->wram;
    if (m->cpu.pc == 0xc254u) {
        course.loaded = ram[0x13bf];
        course.built = 0;
        memcpy(course.seed, ram + 0x1f45, 10);
        memcpy(course.layout, ram + 0x1b00, 1024);
        memcpy(course.layout + 0x400, ram + 0xa99, 64);
        memcpy(course.layout + 0x440, ram + 0xd75, 64);
        memcpy(course.layout + 0x480, ram + 0x1f00, 64);
        memcpy(course.layout + 0x4c0, ram + 0xdb5, 16);
        memcpy(course.layout + 0x4d0, ram + 0x1f42, 2);
        course.layout[0x4d2] = ram[0x1f40];
    } else {
        course.built = ram[0x13bf];
        memcpy(course.pickup_seed, ram + 0x1f45, 10);
        memcpy(course.back, ram + 0x10000, PLANE);
        memcpy(course.front, ram + 0x3500, PLANE);
    }
}

EMSCRIPTEN_KEEPALIVE const void *rnr_track_audit(void) {
    return &course;
}

/* The same terrain pass as a game camera, without any sprites or HUD. */
EMSCRIPTEN_KEEPALIVE const uint32_t *rnr_track_window(int left, int top) {
    extern const uint8_t *rnr_race_ram(void);
    extern const uint8_t *rnr_vram(void);
    extern const uint16_t *rnr_colors(void);
    static RnrRaster raster;
    static uint32_t pixels[256 * 224];
    const uint8_t *ram = rnr_race_ram();
    if (!ram || left < 0 || left > 3072-256 || top < 0 || top >= 912) return NULL;
    rnr_raster_prepare(&raster, ram, rnr_vram(), rnr_colors());
    raster.output = pixels;
    raster.width = 256;
    raster.height = 224;
    rnr_terrain(&raster, left, top);
    return pixels;
}
