#include "rnr_track.h"
#include <string.h>

/* The temporary strip pool starts at the same byte index in both tables.
   Each 2-byte row reference identifies one 8-byte copy of four tile words. */
enum { FIRST_COPY = 0x2800, COPY_COUNT = 300, STRIP_BYTES = 8 };

static unsigned read_word(const uint8_t *p) {
    return p[0] | (unsigned)p[1] << 8;
}

static const uint8_t *source_strip(const uint8_t *ram, unsigned ref) {
    /* Bit 1 selects the alternate row, including its tile flip attributes. */
    if ((ref & 1) || ref >= 5320) return NULL;
    unsigned offset = read_word(ram + 0x15dc0 + ref);
    if ((offset & 7) || offset >= 6064) return NULL;
    return ram + 0x189c0 + offset;
}

static int available(const RnrTrack *map, const uint8_t *ram, const uint8_t *clones,
                     unsigned used, unsigned x, unsigned y) {
    if (x >= 384) return 0;
    unsigned pos = y*96 + x/4, offset = (x & 3)*2;
    unsigned ref = map->back[pos];
    const uint8_t *back;
    if (ref >= FIRST_COPY) {
        if ((ref & 1) || ref >= FIRST_COPY + used*2) return -1;
        back = clones + (ref - FIRST_COPY)*4;
    } else {
        back = source_strip(ram, ref);
        if (!back) return -1;
    }
    /* Raised backgrounds and previous pickups mask the road. */
    if (read_word(back + offset) & 0x2000) return 0;
    const uint8_t *road = source_strip(ram, map->front[pos]);
    if (!road) return -1;
    return (read_word(road + offset) & 0x3c00) == 0x0400;
}

static int put_tile(RnrTrack *map, const uint8_t *ram, uint8_t *clones,
                    unsigned *used, unsigned x, unsigned y, const uint8_t *tile) {
    uint16_t *ref = &map->back[y*96 + x/4];
    if (*ref < FIRST_COPY) {
        const uint8_t *original = source_strip(ram, *ref);
        if (!original || *used == COPY_COUNT) return 0;
        memcpy(clones + *used*STRIP_BYTES, original, STRIP_BYTES);
        *ref = (uint16_t)(FIRST_COPY + *used*2);
        ++*used;
    }
    /* Both candidate cells passed available() before either was changed. */
    memcpy(clones + (*ref - FIRST_COPY)*4 + (x & 3)*2, tile, 2);
    return 1;
}

static unsigned choose(uint8_t seed[10], unsigned mask, unsigned limit) {
    for (unsigned attempt = 0; attempt < 4096; ++attempt) {
        unsigned n = rnr_track_random(seed) & mask;
        if (n < limit) return n;
    }
    return limit;
}

int rnr_track_pickups(RnrTrack *map, const uint8_t *tables, const uint8_t *ram,
                      const uint8_t seed[10], uint8_t clones[2400]) {
    if (!map || map->failed || !tables || !ram || !seed || !clones) return -1;
    if (ram[0x255]) return 0;  /* Attract mode skips placement. */
    unsigned selector = 3;     /* Versus uses a fixed count row. */
    if (!ram[0x31c]) {
        unsigned difficulty = ram[0x336], planet = ram[0x299];
        if (difficulty >= 3 || planet >= 6) return -1;
        selector = tables[0x5cfe + difficulty*8 + planet];
    }
    if (selector >= 4) return -1;
    unsigned row = tables[0x5d1b + selector];
    if (row < 4 || row > 19 || (row-4)%5) return -1;
    uint8_t random[10];
    memcpy(random, seed, sizeof random);
    unsigned used = 0;
    for (unsigned kind = 0; kind < 5; ++kind) {
        unsigned pair = tables[0x5d16 + kind];
        if ((pair & 3) || pair > 16) return -1;
        const uint8_t *tiles = tables + 0x638f + pair;
        unsigned left = tables[0x5d1b + row + kind];
        while (left--) {
            unsigned attempts = 0;
            for (;;) {
                if (++attempts > 16384) return -1;
                /* Draw X and Y separately. Row 114 is a valid RNG draw,
                   with an empty road on all stock courses. */
                unsigned x = choose(random, 511, 384);
                unsigned y = choose(random, 127, 115);
                if (x >= 384 || y >= 115) return -1;
                int a = available(map, ram, clones, used, x, y);
                if (a < 0) return -1;
                if (!a) continue;
                int b = available(map, ram, clones, used, x+1, y);
                if (b < 0) return -1;
                if (!b) continue;
                /* $80:E34C allocates the right strip first at a boundary. */
                if (!put_tile(map, ram, clones, &used, x+1, y, tiles+2) ||
                    !put_tile(map, ram, clones, &used, x, y, tiles)) return -1;
                break;
            }
        }
    }
    return (int)used;
}

static void store_word(uint8_t *p, unsigned value) {
    p[0] = (uint8_t)value;
    p[1] = (uint8_t)(value >> 8);
}

int rnr_track_place_pickups(uint8_t *ram, const uint8_t *tables,
                            const RnrTrackPickup *items, unsigned count) {
    if (!ram || !tables || (!items && count) || count > RNR_TRACK_MAX_PICKUPS ||
        read_word(ram + 0x1264) != FIRST_COPY || read_word(ram + 0x1266) != FIRST_COPY)
        return -1;

    /* Work on both layers privately. An invalid final object must not leave
       an earlier half-pair on the road or advance either strip cursor. */
    RnrTrack map;
    uint8_t clones[COPY_COUNT * STRIP_BYTES];
    memcpy(map.back, ram + 0x10000, sizeof map.back);
    memcpy(map.front, ram + 0x3500, sizeof map.front);
    /* A stale reference could alias a newly allocated strip, causing a
       second decal to appear somewhere outside the authored positions. */
    for (unsigned i = 0; i < 114*96; ++i)
        if (map.back[i] >= FIRST_COPY || map.front[i] >= FIRST_COPY) return -1;
    unsigned used = 0;
    for (unsigned i = 0; i < count; ++i) {
        unsigned x = items[i].x, y = items[i].y, kind = items[i].kind;
        if (x >= 383 || y >= 114 || kind > RNR_TRACK_REPAIR) return -1;
        if (available(&map, ram, clones, used, x, y) != 1 ||
            available(&map, ram, clones, used, x+1, y) != 1) return -1;

        /* The collision routine uses both the decal's priority bit and its
           tile number. Only an intact two-tile pair of this kind is valid. */
        unsigned pair = tables[0x5d16 + kind];
        if (pair != kind*4) return -1;
        const uint8_t *tiles = tables + 0x638f + pair;
        unsigned tile = 0x23f6 + kind*2;
        if (read_word(tiles) != tile || read_word(tiles+2) != tile+1) return -1;
        if (!put_tile(&map, ram, clones, &used, x+1, y, tiles+2) ||
            !put_tile(&map, ram, clones, &used, x, y, tiles)) return -1;
    }

    /* $80:894D initializes this index once. The native collection routine
       needs those exact pointers to find the pair and erase both tiles. */
    for (unsigned i = 0; i < used; ++i)
        if (read_word(ram + 0x185c0 + 2*i) != FIRST_COPY + STRIP_BYTES*i) return -1;
    memcpy(ram + 0x10000, map.back, sizeof map.back);
    memcpy(ram + 0x1b1c0, clones, used * STRIP_BYTES);
    store_word(ram + 0x1264, FIRST_COPY + 2*used);
    store_word(ram + 0x1266, FIRST_COPY + STRIP_BYTES*used);
    return (int)used;
}
