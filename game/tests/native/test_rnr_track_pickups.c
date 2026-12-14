#include "rnr_track.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define CHECK(x) do { if (!(x)) { \
    fprintf(stderr, "custom pickups line %d: %s\n", __LINE__, #x); exit(EXIT_FAILURE); \
} } while (0)

static uint8_t ram[0x20000], before[sizeof ram], tables[0x63a3];

static void store(uint8_t *p, unsigned n) {
    p[0] = (uint8_t)n;
    p[1] = (uint8_t)(n >> 8);
}

static unsigned word(unsigned address) {
    return ram[address] | ((unsigned)ram[address+1] << 8);
}

static void reset(void) {
    memset(ram, 0, sizeof ram);
    store(ram + 0x1264, 0x2800);
    store(ram + 0x1266, 0x2800);
    for (unsigned i = 0; i < 300; ++i)
        store(ram + 0x185c0 + 2*i, 0x2800 + 8*i);
    /* Row 0 has a clean road, row 2 is raised, row 4 has no road. */
    store(ram + 0x15dc2, 8);
    store(ram + 0x15dc4, 16);
    for (unsigned i = 0; i < 4; ++i) {
        store(ram + 0x189c0 + 2*i, 0x400 + i);
        store(ram + 0x189c8 + 2*i, 0x2000 + i);
    }
    for (unsigned i = 0; i < 5; ++i) {
        tables[0x5d16+i] = (uint8_t)(4*i);
        store(tables + 0x638f + 4*i, 0x23f6 + 2*i);
        store(tables + 0x6391 + 4*i, 0x23f7 + 2*i);
    }
}

static void reject(const RnrTrackPickup *items, unsigned count) {
    memcpy(before, ram, sizeof ram);
    CHECK(rnr_track_place_pickups(ram, tables, items, count) == -1);
    CHECK(!memcmp(ram, before, sizeof ram));
}

int main(void) {
    const RnrTrackPickup items[] = {
        {3,0,RNR_TRACK_CASH}, {1,0,RNR_TRACK_CHARGE}, {6,0,RNR_TRACK_REPAIR},
        {0,113,RNR_TRACK_SLIP}, {382,113,RNR_TRACK_DAMAGE}
    };
    reset();
    CHECK(rnr_track_place_pickups(ram, tables, NULL, 0) == 0);
    CHECK(rnr_track_place_pickups(ram, tables, items, 5) == 4);
    /* The first pair crosses a strip boundary. The next two reuse both
       clones, preserving the remaining road tile in each one. */
    CHECK(word(0x10000) == 0x2802 && word(0x10002) == 0x2800);
    CHECK(word(0x1b1c0) == 0x23fb && word(0x1b1c2) == 0x401);
    CHECK(word(0x1b1c4) == 0x23fe && word(0x1b1c6) == 0x23ff);
    CHECK(word(0x1b1c8) == 0x400 && word(0x1b1ca) == 0x23fc);
    CHECK(word(0x1b1cc) == 0x23fd && word(0x1b1ce) == 0x23fa);
    CHECK(word(0x1b1d0) == 0x23f6 && word(0x1b1d2) == 0x23f7);
    CHECK(word(0x1b1dc) == 0x23f8 && word(0x1b1de) == 0x23f9);
    CHECK(word(0x1264) == 0x2808 && word(0x1266) == 0x2820);
    reject(items, 1);  /* No overwriting live copies. */
    memcpy(before, ram, sizeof ram);
    reset();
    CHECK(rnr_track_place_pickups(ram, tables, items, 5) == 4);
    CHECK(!memcmp(ram, before, sizeof ram));

    reset();
    const RnrTrackPickup invalid[] = {{383,0,1}, {0,114,1}, {0,0,5}, {65535,255,0}};
    for (unsigned i = 0; i < sizeof invalid / sizeof invalid[0]; ++i) reject(invalid+i, 1);
    reject(NULL, 1);
    reject(items, RNR_TRACK_MAX_PICKUPS + 1);
    const RnrTrackPickup overlap[] = {{3,0,2}, {4,0,1}};
    reject(overlap, 2);
    store(ram + 0x10002, 2);
    reject(items, 1);
    reset();
    store(ram + 0x3502, 4);
    reject(items, 1);
    reset();
    store(ram + 0x185c2, 0x2810);
    reject(items, 1);
    reset();
    store(ram + 0x10008, 0x2800);  /* Stale alias outside the selected cells. */
    reject(items, 1);
    reset();
    tables[0x638f+10] = 0;
    reject(items, 1);
    reset();
    RnrTrackPickup full[RNR_TRACK_MAX_PICKUPS];
    for (unsigned i = 0; i < RNR_TRACK_MAX_PICKUPS; ++i) {
        full[i].x = 3;
        full[i].y = (uint8_t)i;
        full[i].kind = RNR_TRACK_CASH;
    }
    CHECK(rnr_track_place_pickups(ram, tables, full, RNR_TRACK_MAX_PICKUPS) == 2*RNR_TRACK_MAX_PICKUPS);
    return 0;
}
