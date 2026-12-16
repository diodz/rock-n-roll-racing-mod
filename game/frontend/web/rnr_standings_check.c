/* Each handoff reads the state at the instruction that consumes it.
   A rollback between two finishers or two podium stores needs no sidecar. */
#include <emscripten/emscripten.h>
#include "rnr_physics_check.h"
#include "rnr_standings.h"

enum { LIVE_RANK = 140, PREVIOUS_RANK, RANK_COUNT, LAPS_REMAINING, NEW_FINISHER,
       FINISH_RANK, PLACE_TAKEN, FILL_CAR, PODIUM_RANK, INVERSE_RANK, INVERSE_CAR };

#ifdef RNR_PHYSICS_CHECK
typedef struct {
    uint32_t live, finish, fill, podium, inverse, writes;
} StandingsStats;
_Static_assert(sizeof(StandingsStats) == 6 * sizeof(uint32_t), "Update physics-parity.mjs");
static StandingsStats stats;
EMSCRIPTEN_KEEPALIVE const StandingsStats *rnr_physics_standings(void) { return &stats; }
void rnr_standings_reset(void) { stats = (StandingsStats){0}; }
#define COUNT(field) (++stats.field)
#else
#define COUNT(field) ((void)0)
#endif

static void result(JSV10_2Machine *m, unsigned car, unsigned field, uint8_t value) {
    rnr_physics_compare(m,car,field,value,(uint8_t)m->cpu.a);
#ifdef RNR_PHYSICS_NATIVE
    m->cpu.a = (uint16_t)((m->cpu.a & 0xff00u) | value);
    COUNT(writes);
#endif
}

static void flag(JSV10_2Machine *m, unsigned car, unsigned field, unsigned mask, int on) {
    rnr_physics_compare(m,car,field,!!on,!!(m->cpu.p & mask));
#ifdef RNR_PHYSICS_NATIVE
    m->cpu.p = (uint8_t)((m->cpu.p & ~mask) | (on ? mask : 0));
    COUNT(writes);
#endif
}

static void live(JSV10_2Machine *m, unsigned car) {
    const uint8_t *r = m->wram;
    switch (m->cpu.pc) {
    case 0x8a11:
        result(m,car,PREVIOUS_RANK,r[0xc4d+car]);
        break;
    case 0x8a17: {
        uint8_t rank = rnr_live_rank(car,r+0xc41,r+0xc45);
#if defined(RNR_PHYSICS_CHECK) && defined(RNR_PHYSICS_NATIVE)
        if (!car && rnr_physics_test_consume(TEST_LIVE_RANK)) {
            uint8_t gates[4] = {0,!rank,0,0}, elapsed[4] = {0};
            rank = rnr_live_rank(car,gates,elapsed);
        }
#endif
        result(m,car,LIVE_RANK,rank);
        COUNT(live);
        break;
    }
    case 0x8a1f:
        if (m->cpu.y < 4) result(m,car,RANK_COUNT,(uint8_t)(r[0xc51+m->cpu.y]+1));
        break;
    }
}

static void finish(JSV10_2Machine *m, unsigned car) {
    const uint8_t *r = m->wram;
    switch (m->cpu.pc) {
    case 0x9354:
        flag(m,car,LAPS_REMAINING,JS_P_Z,!r[0xef1+car]);
        break;
    case 0x9359:
        flag(m,car,NEW_FINISHER,JS_P_Z,!rnr_new_finisher(r[0xc01],r[0xef1+car]));
        break;
    case 0x935e: {
        /* Cars cross in slot order. The timed INC following the store
           advances the counter before the next car can reach this point. */
        uint8_t rank = r[0xb8e];
#if defined(RNR_PHYSICS_CHECK) && defined(RNR_PHYSICS_NATIVE)
        if (!car && !rank && rnr_physics_test_consume(TEST_FINISH_RANK)) rank = 2;
#endif
        result(m,car,FINISH_RANK,rank);
        COUNT(finish);
        break;
    }
    }
}

static void podium(JSV10_2Machine *m) {
    const uint8_t *r = m->wram, *finish = r+0xefd, *ranks = r+0xc39;
    unsigned pc = m->cpu.pc, place = m->cpu.y;
    switch (pc) {
    case 0xfd14:
        if (place < 4) flag(m,place,PLACE_TAKEN,JS_P_C,rnr_place_taken((uint8_t)place,finish));
        break;
    case 0xfd1a: {
        /* Only vacant places reach this store. C39 still holds each car's
           cursor. EFD includes every placement committed on earlier passes. */
        uint8_t car = rnr_fill_car(finish,ranks);
#if defined(RNR_PHYSICS_CHECK) && defined(RNR_PHYSICS_NATIVE)
        if (car == 3 && finish[2] >= 4 && rnr_physics_test_consume(TEST_PODIUM)) {
            uint8_t swapped[4] = {ranks[0],ranks[1],ranks[3],ranks[2]};
            car = rnr_fill_car(finish,swapped);
        }
#endif
        if (car >= 4) return;
        rnr_physics_compare(m,car,FILL_CAR,car,m->cpu.x);
#ifdef RNR_PHYSICS_NATIVE
        m->cpu.x = car;
        COUNT(writes);
#endif
        COUNT(fill);
        break;
    }
    case 0xfcdc: case 0xfce2: case 0xfce8: case 0xfcee: {
        unsigned car = (pc-0xfcdc)/6;
        result(m,car,PODIUM_RANK,finish[car]);
        COUNT(podium);
        break;
    }
    case 0xfcf6: case 0xfcfd: case 0xfd04: case 0xfd0b: {
        /* C39 is now complete. EFD is being overwritten with the inverse
           permutation, so it cannot be used as the source on later stores. */
        unsigned car = (pc-0xfcf6)/7;
        uint8_t cars[4];
        if (!rnr_invert_standings(ranks,cars)) return;
        rnr_physics_compare(m,car,INVERSE_RANK,ranks[car],m->cpu.x);
#ifdef RNR_PHYSICS_NATIVE
        m->cpu.x = ranks[car];
        COUNT(writes);
#endif
        result(m,car,INVERSE_CAR,cars[ranks[car]]);
        COUNT(inverse);
        break;
    }
    }
}

void rnr_standings_before_step(JSV10_2Machine *m) {
    if (m->cpu.e || (m->cpu.p & (JS_P_M | JS_P_X)) != (JS_P_M | JS_P_X)) return;
    unsigned car = m->cpu.x;
    if (m->cpu.pbr == 0x80) {
        if (car < 4) finish(m,car);
    } else if (m->cpu.pbr == 0x81) {
        if (m->cpu.pc >= 0xfcd9) podium(m);
        else if (car < 4) live(m,car);
    }
}
