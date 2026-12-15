/* Sample at the return from the geometry lookup, before the first
   consumer. No predicted road or flight state survives an instruction. */
#include "rnr_physics_check.h"
#include "rnr_air.h"
#include "rnr_library.h"
#include "rnr_terrain.h"

enum { CELL = 44, TILE, U, V, FLOOR_Z, GRADE, ROAD_SPEED, TAKEOFF, LAUNCH_Z,
       LAUNCH_FRACTION, INITIAL_SPEED, DELTA_Z, HEIGHT_FRACTION, HEIGHT,
       GRAVITY, CLAMP };

#ifdef RNR_PHYSICS_CHECK
#include <emscripten/emscripten.h>
typedef struct {
    uint32_t cars, objects, outside, uphill, downhill, takeoffs, flight, clamps,
             writes, shifts;
} ElevationStats;
_Static_assert(sizeof(ElevationStats) == 10 * sizeof(uint32_t), "Update physics-parity.mjs");
static ElevationStats stats;
EMSCRIPTEN_KEEPALIVE const ElevationStats *rnr_physics_elevation(void) { return &stats; }
void rnr_elevation_reset(void) { stats = (ElevationStats){0}; }
#ifdef RNR_PHYSICS_NATIVE
void rnr_elevation_count_shift(unsigned instructions) { stats.shifts += instructions; }
#endif
#define COUNT(field) (++stats.field)
#else
#define COUNT(field) ((void)0)
#endif

static void store(JSV10_2Machine *m, unsigned i, unsigned field, unsigned addr, uint8_t v) {
    rnr_physics_compare(m,i,field,v,m->wram[addr]);
#ifdef RNR_PHYSICS_NATIVE
    m->wram[addr] = v;
    COUNT(writes);
#endif
}

/* Change only the low byte presented to the next timed store. */
static void result(JSV10_2Machine *m, unsigned i, unsigned field, uint8_t v) {
    rnr_physics_compare(m,i,field,v,(uint8_t)m->cpu.a);
#ifdef RNR_PHYSICS_NATIVE
    m->cpu.a = (uint16_t)((m->cpu.a & 0xff00u) | v);
    COUNT(writes);
#endif
}

static int16_t whole(const uint8_t *p) {
    return (int16_t)(p[0] | (unsigned)p[1] << 8);
}

static void sample(JSV10_2Machine *m, unsigned i) {
    const uint8_t *r = m->wram;
    int16_t x = whole(r+0xbb0), y = whole(r+0xbb2);
#if defined(RNR_PHYSICS_CHECK) && defined(RNR_PHYSICS_NATIVE)
    if (!i && rnr_physics_test_consume(TEST_ROAD)) {
        x -= 16;
        y -= 8;
    }
#endif
    /* Read the live, editable course. An out-of-bounds projection can
       exceed the packed lookup table, so use the logical bus for indices. */
    uint8_t row = RNR_BUS_DATA(m->rom,0x21c2 + rnr_terrain_row_index(x,y));
    uint8_t col = row < 8 ? RNR_BUS_DATA(m->rom,0x21c2 + rnr_terrain_col_index(x,y)) : 0;
    RnrTerrain t = rnr_terrain_sample(r+0x1b00,row,col,RNR_TABLE(m->rom,0x1d80),
                                     x,y,(int8_t)r[0xbc0],(int8_t)r[0xbc1]);
#ifdef RNR_PHYSICS_CHECK
    if (i < 4) ++stats.cars;
    else ++stats.objects;
    if (row >= 8 || col >= 8) ++stats.outside;
    if (t.slope > 0) ++stats.uphill;
    if (t.slope < 0) ++stats.downhill;
#endif
    store(m,i,V,0xba5,t.v);
    if (row < 8) {
        store(m,i,U,0xba3,t.u);
        store(m,i,CELL,0xb9f,t.cell);
    }
    store(m,i,TILE,0xb9e,t.tile);
    store(m,i,FLOOR_Z,0xbab,t.height);
    store(m,i,GRADE,0xbb6,(uint8_t)t.slope);
    store(m,i,ROAD_SPEED,0xbbb,(uint8_t)t.speed);
}

void rnr_elevation_before_step(JSV10_2Machine *m) {
    unsigned pc = m->cpu.pc;
    const uint8_t *r = m->wram;
    /* During the lookup X holds a temporary grade. The second call site
       samples the terrain for objects without a current car. */
    if (pc == 0x9bd0) { sample(m,4); return; }
    unsigned i = pc == 0x9ae6 ? r[0xbd0] : m->cpu.x;
    if (i >= 4) return;
    switch (pc) {
    case 0x9ae6: sample(m,i); break;
    case 0x9af8: {
        uint8_t velocity = r[0xbba];
#if defined(RNR_PHYSICS_CHECK) && defined(RNR_PHYSICS_NATIVE)
        if (!i && rnr_physics_test_consume(TEST_LAUNCH)) velocity = r[0xbbb];
#endif
        int launch = rnr_air_takeoff(r[0xbbb],velocity);
        rnr_physics_compare(m,i,TAKEOFF,launch,!!(m->cpu.p & JS_P_N));
#ifdef RNR_PHYSICS_NATIVE
        m->cpu.p = (uint8_t)((m->cpu.p & ~JS_P_N) | (launch ? JS_P_N : 0));
        COUNT(writes);
#endif
#ifdef RNR_PHYSICS_CHECK
        if (launch) ++stats.takeoffs;
#endif
        break;
    }
    case 0x9b11: result(m,i,LAUNCH_FRACTION,RNR_AIR_LAUNCH_FRACTION); break;
    case 0x9b1f: result(m,i,LAUNCH_Z,rnr_air_launch_height(r[0xbab],r[0xbac+i])); break;
    case 0x9b43: {
        uint8_t velocity = r[0xbba];
#if defined(RNR_PHYSICS_CHECK) && defined(RNR_PHYSICS_NATIVE)
        if (!i && rnr_physics_test_consume(TEST_FLIGHT)) velocity = 0;
#endif
        result(m,i,INITIAL_SPEED,velocity);
        break;
    }
    case 0x9d6c: {
        uint16_t delta = rnr_air_delta(r[0xbbb]);
        store(m,i,DELTA_Z,0xbc3,(uint8_t)(delta >> 8));
        store(m,i,DELTA_Z,0xbc4,(uint8_t)delta);
        COUNT(flight);
        break;
    }
    case 0x9d73: case 0x9d7c: {
        /* The fractional byte is stored first. Undo its addition modulo
           256 to recover the incoming height even after a mid-step load. */
        uint8_t low = r[0xbc6];
        if (pc == 0x9d7c) low -= r[0xbc4];
        uint16_t z = rnr_air_integrate((uint16_t)(r[0xbc5]*256 + low),r[0xbbb]);
        if (pc == 0x9d73) result(m,i,HEIGHT_FRACTION,(uint8_t)z);
        else result(m,i,HEIGHT,(uint8_t)(z >> 8));
        break;
    }
    case 0x9b50: result(m,i,GRAVITY,rnr_air_gravity(r[0xbbb],r[0x1f41])); break;
    case 0x9339: {
        uint8_t speed = (uint8_t)rnr_air_clamp(r[0xbbb]);
#ifdef RNR_PHYSICS_CHECK
        if (speed != r[0xbbb]) ++stats.clamps;
#endif
        result(m,i,CLAMP,speed);
        break;
    }
    }
}
