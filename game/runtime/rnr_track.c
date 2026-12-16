/* Both the independent grid and the compatibility verifier use the same
   road, scenery and pickup passes before converting cells for driving. */
#ifdef RNR_LIBRARY
#include "rnr_track.h"
#include "rnr_series.h"
#include "rnr_library.h"
#include "rnr_resource.h"
#include "v10_2_machine.h"
#include <string.h>
#ifdef __EMSCRIPTEN__
#include <emscripten/emscripten.h>
#endif

enum {
    FOREGROUND = 0x3500, BACKGROUND = 0x10000,
    STRIP_INDEX = 0x185c0, STRIP_DATA = 0x1b1c0, FIRST_STRIP = 0x2800
};

static unsigned counters[RNR_TRACK_STAT_COUNT];

#ifdef __EMSCRIPTEN__
EMSCRIPTEN_KEEPALIVE
#endif
unsigned rnr_track_stats(unsigned key) {
    return key < RNR_TRACK_STAT_COUNT ? counters[key] : 0;
}

static unsigned word(const uint8_t *p) {
    return (unsigned)p[0] | (unsigned)p[1] << 8;
}

/* Reusable scratch. The independent loader always starts a fresh pass.
   A restore midway through the timed verifier can skip its start hook,
   so pending predictions are compared only and never installed. */
static struct {
    RnrTrack map;
    uint8_t clones[2400];
    unsigned track, terrain, used;
} prediction;

static int same_planes(const RnrTrack *map, const uint8_t *ram) {
    /* WebAssembly and the game both store 16-bit words little-endian.
       Compare the 115th scratch row as well as the 114 displayed rows. */
    return !memcmp(ram + BACKGROUND, map->back, sizeof map->back) &&
           !memcmp(ram + FOREGROUND, map->front, sizeof map->front);
}

static int build_planes(JSV10_2Machine *m, int verify) {
    uint8_t *ram = m->wram;
    uint8_t bank[0x8000];
    unsigned track = ram[0x13bf], terrain = ram[0x1f44];
    RnrTrack map = {.bank = bank};
    prediction.track = 0;
    rnr_library_copy(m->rom, 0x90000, bank, sizeof bank);
    if (!rnr_track_roads(&map, ram + 0x1b00, terrain)) {
        ++counters[RNR_MAP_FAILURE];
        return 0;
    }
    unsigned handler = rnr_track_decorate(&map, track, terrain);
    if (!handler) {
        ++counters[RNR_MAP_FAILURE];
        return 0;
    }
    /* The dispatch selector doubles as two bytes of the pickup seed.
       Keep the timed result intact on any unverified map or selector. */
    if (verify && (word(ram + 0x1f47) != handler || !same_planes(&map, ram))) {
        ++counters[RNR_MAP_MISMATCH];
        return 0;
    }
    memcpy(ram + BACKGROUND, map.back, sizeof map.back);
    memcpy(ram + FOREGROUND, map.front, sizeof map.front);
    ram[0x1f47] = (uint8_t)handler;
    ram[0x1f48] = (uint8_t)(handler >> 8);
    counters[RNR_MARKERS_NORMAL] += map.markers[0];
    counters[RNR_MARKERS_ALTERNATE] += map.markers[1];
    ++counters[verify ? RNR_MAP_MATCH : RNR_NATIVE_MAPS];
    return 1;
}

static void pickup_tables(const JSV10_2Machine *m, uint8_t *tables) {
    rnr_library_copy(m->rom, 0x5cfe, tables + 0x5cfe, 0x35);
    rnr_library_copy(m->rom, 0x638f, tables + 0x638f, 0x14);
}

/* Preflight the exact map and both tiles of every authored pickup on
   all six planets. This path never touches live RAM or prediction state. */
int rnr_track_check_course(const uint8_t *store, const RnrCourse *course,
                           const RnrCourseLayout *layout) {
    if (!store || !course || !layout) return 0;
    uint8_t ram[0x20000] = {0}, bank[0x8000], tables[0x63a3] = {0};
    rnr_library_copy(store, 0x90000, bank, sizeof bank);
    rnr_library_copy(store, 0x5cfe, tables + 0x5cfe, 0x35);
    rnr_library_copy(store, 0x638f, tables + 0x638f, 0x14);
    for (unsigned i = 0; i < 2*RNR_TRACK_MAX_PICKUPS; ++i) {
        ram[STRIP_INDEX + 2*i] = (uint8_t)(8*i);
        ram[STRIP_INDEX + 2*i+1] = (uint8_t)((FIRST_STRIP + 8*i) >> 8);
    }
    for (unsigned planet = 0; planet < 6; ++planet) {
        RnrTrack map = {.bank = bank};
        unsigned terrain = RNR_BUS_DATA(store, 0x4320+planet);
        if (!rnr_track_roads(&map, &layout->cells[0][0], terrain) ||
            !rnr_track_decorate(&map, course->id, terrain)) return 0;
        if (!course->pickup_count) continue;
        unsigned rows = word(RNR_TABLE(store, 0x4332 + 2*planet));
        unsigned groups = word(RNR_TABLE(store, 0x4326 + 2*planet));
        if (rows >= 24 || groups >= 24 ||
            rnr_resource(store, rows, ram + 0x15dc0, 5320) != 5320 ||
            !rnr_resource(store, groups, ram + 0x189c0, 6064)) return 0;
        memcpy(ram + BACKGROUND, map.back, sizeof map.back);
        memcpy(ram + FOREGROUND, map.front, sizeof map.front);
        ram[0x1264] = ram[0x1266] = 0;
        ram[0x1265] = ram[0x1267] = FIRST_STRIP >> 8;
        if (rnr_track_place_pickups(ram, tables, course->pickups, course->pickup_count) < 0)
            return 0;
    }
    return 1;
}

static int place_pickups(JSV10_2Machine *m, const RnrCourse *course) {
    uint8_t tables[0x63a3] = {0};
    pickup_tables(m, tables);
    int used = rnr_track_place_pickups(m->wram, tables, course->pickups, course->pickup_count);
    if (used < 0) {
        ++counters[RNR_PICKUP_FAILURE];
        return 0;
    }
    ++counters[RNR_CUSTOM_PLACEMENTS];
    counters[RNR_CLONED_STRIPS] += (unsigned)used;
    return 1;
}

static int stock_pickups(JSV10_2Machine *m, int verify) {
    uint8_t *ram = m->wram;
    uint8_t tables[0x63a3] = {0};
    RnrTrack *map = &prediction.map;
    prediction.track = 0;
    /* Only the count, type and paired decal tables are needed. Use the
       exact live state at $80:DCBF, including the arbitrary ten-byte seed. */
    pickup_tables(m, tables);
    memcpy(map->back, ram + BACKGROUND, sizeof map->back);
    memcpy(map->front, ram + FOREGROUND, sizeof map->front);
    map->failed = 0;
    uint8_t seed[10];
    memcpy(seed, ram + 0x1f45, sizeof seed);
    int count = rnr_track_pickups(map, tables, ram, seed, prediction.clones);
    if (count < 0 || (unsigned)count > sizeof prediction.clones / 8) {
        ++counters[RNR_PICKUP_FAILURE];
        return 0;
    }
    if (verify) {
        prediction.track = ram[0x13bf];
        prediction.terrain = ram[0x1f44];
        prediction.used = (unsigned)count;
    } else {
        memcpy(ram + 0x1f45, seed, sizeof seed);
        memcpy(ram + BACKGROUND, map->back, sizeof map->back);
        memcpy(ram + STRIP_DATA, prediction.clones, 8 * count);
        unsigned index = FIRST_STRIP + 2 * count, next = FIRST_STRIP + 8 * count;
        ram[0x1264] = (uint8_t)index;
        ram[0x1265] = (uint8_t)(index >> 8);
        ram[0x1266] = (uint8_t)next;
        ram[0x1267] = (uint8_t)(next >> 8);
        ++counters[RNR_NATIVE_PLACEMENTS];
        counters[RNR_CLONED_STRIPS] += (unsigned)count;
    }
    return 1;
}

/* The independent grid has no timed placement pass. Build directly from
   the selected layout, then publish the strip pool and post-pickup RNG. */
int rnr_track_grid(JSV10_2Machine *m) {
    uint8_t *ram = m->wram;
    ram[0x1f45] = ram[0x13bf];
    if (!build_planes(m, 0)) return 0;
    ram[0x1264] = ram[0x1266] = 0;
    ram[0x1265] = ram[0x1267] = FIRST_STRIP >> 8;
    for (unsigned i = 0; i < sizeof prediction.clones / 8; ++i) {
        ram[STRIP_INDEX + 2*i] = (uint8_t)(8*i);
        ram[STRIP_INDEX + 2*i+1] = (uint8_t)((FIRST_STRIP + 8*i) >> 8);
    }
    memset(ram + STRIP_DATA, 0, sizeof prediction.clones);
    const RnrCourse *course = rnr_series_course(ram[0x13bf]);
    if (course && !ram[0x255]) return place_pickups(m, course);
    return stock_pickups(m, 0);
}

static int same_pool(const uint8_t *ram) {
    unsigned count = prediction.used;
    if (word(ram + 0x1264) != FIRST_STRIP + 2 * count ||
        word(ram + 0x1266) != FIRST_STRIP + 8 * count) return 0;
    for (unsigned i = 0; i < sizeof prediction.clones / 8; ++i)
        if (word(ram + STRIP_INDEX + 2 * i) != FIRST_STRIP + 8 * i) return 0;
    /* Only allocated strips have defined contents. */
    return !memcmp(ram + STRIP_DATA, prediction.clones, 8 * count);
}

static void check_pickups(const uint8_t *ram) {
    if (!prediction.track || prediction.track != ram[0x13bf] ||
        prediction.terrain != ram[0x1f44]) {
        ++counters[RNR_PICKUP_SKIPPED];
    } else if (!same_planes(&prediction.map, ram) || !same_pool(ram)) {
        ++counters[RNR_PICKUP_MISMATCH];
    } else {
        ++counters[RNR_PICKUP_MATCH];
        counters[RNR_CLONED_STRIPS] += prediction.used;
    }
    prediction.track = 0;
}

void rnr_track_before_step(JSV10_2Machine *m) {
    /* An interrupt may defer an instruction to a later step. */
    if (m->cpu.pbr != 0x80 || m->cpu.e || !m->rom ||
        m->scheduler.cpu_stop != JSV10_2_CPU_RUNNING || m->pending_bus_stop ||
        m->scheduler.nmi_pending || m->scheduler.nmi_signal ||
        (m->scheduler.irq_source && !(m->cpu.p & JS_P_I))) return;
    /* Read the resolved course from snapshot memory even if the player
       changed their selection for the next race or restored mid-load. */
    const RnrCourse *course = rnr_series_course(m->wram[0x13bf]);
    switch (m->cpu.pc) {
    case 0xc258: build_planes(m, 1); break;
    case 0xdcbf: if (!course) stock_pickups(m, 1); break;
    case 0xdce5:
        /* STA $13AF stores the random count for each item type. A zero
           count leaves the strip pool clean for authored placements. */
        if (course) m->cpu.a = 0;
        break;
    case 0xb99c:
        if (course) place_pickups(m, course);
        else check_pickups(m->wram);
        break;
    }
}
#endif
