/* Every gate uses the current timed inputs, so
   restoring a slot midway through the ordered pair scan needs no scratch. */
#include <emscripten/emscripten.h>
#include "rnr_rival_check.h"
#include "rnr_rival.h"

enum {
    HP = 80, LAPS, TILE, AXIS, ALONG, DIRECTION, CELL, LANE, SIDE, DISTANCE,
    COOLDOWN, HEADING, ROLL, FALLBACK, BOOST_TYPE, BOOST_STOCK, BOOST_TILE,
    BOOST_CELL, BOOST_ROLL, BOOST_REQUEST
};

#ifdef RNR_PHYSICS_CHECK
typedef struct {
    uint32_t pairs, humans, candidates, near_rolls, forward_rolls, fallback_rolls,
             near_actions, forward_actions, boost_checks, boost_rolls, boosts, writes;
} RivalStats;
_Static_assert(sizeof(RivalStats) == 12 * sizeof(uint32_t), "Update physics-parity.mjs");
static RivalStats stats;
EMSCRIPTEN_KEEPALIVE const RivalStats *rnr_physics_rivals(void) { return &stats; }
void rnr_rival_reset(void) { stats = (RivalStats){0}; }
#define COUNT(field) (++stats.field)
#else
#define COUNT(field) ((void)0)
#endif

static void flag(JSV10_2Machine *m, unsigned field, unsigned mask, int on) {
    rnr_physics_compare(m,m->cpu.x,field,!!on,!!(m->cpu.p & mask));
#ifdef RNR_PHYSICS_NATIVE
    m->cpu.p = (uint8_t)((m->cpu.p & ~mask) | (on ? mask : 0));
    COUNT(writes);
#endif
}

static void store(JSV10_2Machine *m, unsigned field, unsigned addr, uint8_t value) {
    rnr_physics_compare(m,m->cpu.x,field,value,m->wram[addr]);
#ifdef RNR_PHYSICS_NATIVE
    m->wram[addr] = value;
    COUNT(writes);
#endif
}

/* The RNG subroutine and its seed updates remain on the original timeline.
   Use the masked result still in A at the branch. A failed forward roll
   may reach a distinct fallback draw. Never sample either in advance. */
static void roll(JSV10_2Machine *m, RnrRivalGate gate) {
    unsigned field = gate == RNR_RIVAL_BOOST ? BOOST_ROLL : gate == RNR_RIVAL_FALLBACK ? FALLBACK : ROLL;
    flag(m,field,JS_P_Z,rnr_rival_roll(gate,(uint8_t)m->cpu.a));
}

static void boost(JSV10_2Machine *m, unsigned i) {
    const uint8_t *r = m->wram;
    unsigned pc = m->cpu.pc;
    switch (pc) {
    case 0xb506: flag(m,BOOST_TYPE,JS_P_Z,!r[0xe3b+i]); break;
    case 0xb50b: flag(m,BOOST_STOCK,JS_P_Z,!rnr_boost_ready(r[0xe3b+i],r[0xea9+i])); break;
    case 0xb513: case 0xb52a: case 0xb549: {
        /* The two lookahead loads already fetched the tile under the live
           course mapping. Neither nested call to the tile check changes A. */
        uint8_t tile = pc == 0xb513 ? r[0xc35+i] : (uint8_t)m->cpu.a;
#if defined(RNR_PHYSICS_NATIVE) && defined(RNR_PHYSICS_CHECK)
        if (pc == 0xb513 && i == 2 && rnr_boost_tile(tile) &&
            rnr_physics_test_consume(TEST_BOOST)) tile = 8;
#endif
        flag(m,BOOST_TILE,JS_P_C,rnr_boost_tile(tile));
        break;
    }
    case 0xb521: case 0xb540: {
        /* The accumulator is 16-bit for each table offset. Wrap the cell
           index before scaling to the 16-byte course record. */
        uint8_t cell = r[0xca7+i];
        if (pc == 0xb540) cell = rnr_boost_cell(r[0xc31+i],cell);
        uint16_t offset = (uint16_t)(16 * cell);
        rnr_physics_compare(m,i,BOOST_CELL,offset,m->cpu.a);
#ifdef RNR_PHYSICS_NATIVE
        m->cpu.a = offset;
        COUNT(writes);
#endif
        break;
    }
    case 0xb552: COUNT(boost_rolls); roll(m,RNR_RIVAL_BOOST); break;
    case 0xb556:
        COUNT(boosts);
        rnr_physics_compare(m,i,BOOST_REQUEST,1,(uint8_t)m->cpu.a);
#ifdef RNR_PHYSICS_NATIVE
        m->cpu.a = (m->cpu.a & 0xff00u) | 1u;
        COUNT(writes);
#endif
        break;
    }
}

static RnrRivalCar car(const uint8_t *r, unsigned i) {
    return (RnrRivalCar){
        .hp = r[0xedf+i], .laps = r[0xef1+i], .tile = r[0xc35+i],
        .cell = r[0xcb1+i], .next = r[0xca7+i], .u = r[0xcdd+i], .v = r[0xce1+i],
        .route = r[0xa4f+i], .heading = r[0xc7a+i], .cooldown = r[0xc4d+i], .mode = r[0xe3b+i]
    };
}

void rnr_rival_before_step(JSV10_2Machine *m, const RnrMods *mods) {
    unsigned i = m->cpu.x, j = m->cpu.y, pc = m->cpu.pc;
    if (i >= 4) return;
    if (pc == 0xb3bb || pc == 0xb501) {
        int human = !rnr_physics_automatic(m,mods,i);
#ifdef RNR_PHYSICS_CHECK
        if (pc == 0xb3bb) {
            ++stats.pairs;
            if (human) ++stats.humans;
        } else if (!human) ++stats.boost_checks;
#endif
        flag(m,pc == 0xb3bb ? HP : BOOST_TYPE,JS_P_Z,human);
        return;
    }
    /* Y is a temporary course offset in the boost scan. */
    if (pc >= 0xb4fe) { boost(m,i); return; }
    if (j >= 4 || j == i) return;
    switch (pc) {
#ifdef RNR_PHYSICS_CHECK
    case 0xb3db: ++stats.candidates; return;
    case 0xb4c5: ++stats.near_actions; return;
    case 0xb4ec: ++stats.forward_actions; return;
#endif
    case 0xb4c3: COUNT(near_rolls); roll(m,RNR_RIVAL_NEAR); return;
    case 0xb4ea: COUNT(forward_rolls); roll(m,RNR_RIVAL_FORWARD); return;
    case 0xb4f9: COUNT(fallback_rolls); roll(m,RNR_RIVAL_FALLBACK); return;
    case 0xb3c0: case 0xb3c5: case 0xb3ca: case 0xb3d2: case 0xb3d9:
    case 0xb3f1: case 0xb419: case 0xb42d: case 0xb437: case 0xb440:
    case 0xb44a: case 0xb457: case 0xb46f: case 0xb49e: case 0xb4ac:
    case 0xb4b8: case 0xb4bc: case 0xb4ca: case 0xb4d0: case 0xb4d7:
    case 0xb4db: case 0xb4df: case 0xb4e3: case 0xb4f2: break;
    default: return;
    }
    RnrRivalCar actor = car(m->wram,i), target = car(m->wram,j);
#if defined(RNR_PHYSICS_NATIVE) && defined(RNR_PHYSICS_CHECK)
    if (pc == 0xb3c0 && i == 2 && j == 0 && actor.hp &&
        rnr_physics_test_consume(TEST_RIVAL)) actor.hp = 0;
#endif
    RnrRivalPlan p = rnr_rival_plan(actor,target);
    switch (pc) {
    case 0xb3c0: flag(m,HP,JS_P_Z,p.gate == RNR_RIVAL_ACTOR_DOWN); break;
    case 0xb3c5: flag(m,LAPS,JS_P_Z,p.gate == RNR_RIVAL_FINISHED); break;
    case 0xb3ca: flag(m,HP,JS_P_Z,p.gate == RNR_RIVAL_TARGET_DOWN); break;
    case 0xb3d2: flag(m,TILE,JS_P_C,p.gate == RNR_RIVAL_ACTOR_OFF); break;
    case 0xb3d9: flag(m,TILE,JS_P_C,p.gate == RNR_RIVAL_TARGET_OFF); break;
    case 0xb3f1: store(m,AXIS,0xa94,p.axis); break;
    case 0xb419:
        store(m,DIRECTION,0xa86,p.target_dir);
        store(m,DIRECTION,0xa87,p.actor_dir);
        flag(m,DIRECTION,JS_P_Z,!p.actor_dir);
        break;
    case 0xb42d:
        store(m,ALONG,0xa91,p.target_along);
        store(m,ALONG,0xa92,p.actor_along);
        break;
    case 0xb437: store(m,CELL,0xa93,p.delta); break;
    case 0xb440: flag(m,TILE,JS_P_C,p.gate == RNR_RIVAL_BEND); break;
    case 0xb44a: flag(m,AXIS,JS_P_Z,!(p.axis & 1)); break;
    case 0xb457: case 0xb46f: flag(m,LANE,JS_P_Z,p.gate != RNR_RIVAL_LANE); break;
    case 0xb49e: flag(m,DIRECTION,JS_P_Z,p.gate == RNR_RIVAL_OPPOSITE); break;
    case 0xb4ac: store(m,SIDE,0xa90,p.side); break;
    case 0xb4b8: flag(m,DISTANCE,JS_P_N,p.distance >= 128); break;
    case 0xb4bc: flag(m,DISTANCE,JS_P_C,p.gate == RNR_RIVAL_FAR); break;
    case 0xb4ca: flag(m,DISTANCE,JS_P_C,p.gate == RNR_RIVAL_NEAR); break;
    case 0xb4d0: flag(m,COOLDOWN,JS_P_Z,!target.cooldown); break;
    case 0xb4d7: flag(m,HEADING,JS_P_Z,actor.heading == 4); break;
    case 0xb4db: flag(m,HEADING,JS_P_Z,actor.heading == 12); break;
    case 0xb4df: flag(m,HEADING,JS_P_Z,actor.heading == 20); break;
    case 0xb4e3: flag(m,HEADING,JS_P_Z,rnr_rival_aligned(actor.heading)); break;
    case 0xb4f2: flag(m,FALLBACK,JS_P_Z,!actor.mode); break;
    }
}
