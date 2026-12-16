/* Resolve the end of a race in the same order as the original timed
   operations. In particular, a seat change can arrive between two passes. */
#ifdef RNR_PHYSICS_CHECK
#include <emscripten/emscripten.h>
#endif
#include "rnr_physics_check.h"
#include "rnr_finish.h"

enum { ENDING = 160, DELAY_CLEAR, DELAY_OVER, PORTS, SOLO, ALL_DONE, START_DELAY,
       FIRST_GROUP, FINISHED, ALIVE, FIRST_BIT, EXIT_RACE, RETIRED };
#ifdef RNR_PHYSICS_CHECK
typedef struct {
    uint32_t checks, waiting, started, held, countdown, recorded, exits, retired, writes;
} FinishStats;
_Static_assert(sizeof(FinishStats) == 9 * sizeof(uint32_t), "Update physics-parity.mjs");
static FinishStats stats;
EMSCRIPTEN_KEEPALIVE const FinishStats *rnr_physics_finish(void) { return &stats; }
void rnr_finish_reset(void) { stats = (FinishStats){0}; }
#define COUNT(field) (++stats.field)
#else
#define COUNT(field) ((void)0)
#endif

static void zero(JSV10_2Machine *m, unsigned field, int on) {
    rnr_physics_compare(m,m->cpu.x,field,!!on,!!(m->cpu.p & JS_P_Z));
#ifdef RNR_PHYSICS_NATIVE
    m->cpu.p = (uint8_t)((m->cpu.p & ~JS_P_Z) | (on ? JS_P_Z : 0));
    COUNT(writes);
#endif
}

static void result(JSV10_2Machine *m, unsigned field, uint8_t value) {
    rnr_physics_compare(m,m->cpu.x,field,value,(uint8_t)m->cpu.a);
#ifdef RNR_PHYSICS_NATIVE
    m->cpu.a = (uint16_t)((m->cpu.a & 0xff00u) | value);
    COUNT(writes);
#endif
}

void rnr_finish_before_step(JSV10_2Machine *m, const RnrMods *mods) {
    if ((m->cpu.p & (JS_P_M | JS_P_X)) != (JS_P_M | JS_P_X)) return;
    const uint8_t *r = m->wram;
    unsigned i = m->cpu.x;
    switch (m->cpu.pc) {
    case 0x9a70:
        COUNT(checks);
        zero(m,ENDING,!r[0xbfe]);
        break;
    case 0x9a7b: {
        /* A holds the OR of the three event bytes sampled at $9a72..$9a78.
           The NMI may have cleared $1ae6 since its read. Do not resample it. */
        int clear = rnr_finish_delay_clear((uint8_t)m->cpu.a);
#if defined(RNR_PHYSICS_NATIVE) && defined(RNR_PHYSICS_CHECK)
        if (rnr_physics_test_consume(TEST_DELAY)) clear = 0;
#endif
        if (!clear) COUNT(held);
        zero(m,DELAY_CLEAR,clear);
        break;
    }
    case 0x9a80:
        /* DEC already ran on its original read/write schedule. */
        COUNT(countdown);
        zero(m,DELAY_OVER,!r[0xbee]);
        break;
    case 0x9a8f: zero(m,PORTS,!r[0xbff]); break;
    case 0x9a93: zero(m,SOLO,r[0xbff] == 2); break;
    case 0x9a98: case 0x9aa7: case 0x9ab3: {
        unsigned extra = rnr_mods_race_active(mods,m) ? mods->driving : 0;
        unsigned n = rnr_finish_drivers(r[0xbff],extra);
        int ready = rnr_finish_ready(n,r+0xef1,r[0xbed]);
#if defined(RNR_PHYSICS_NATIVE) && defined(RNR_PHYSICS_CHECK)
        if (ready && rnr_physics_test_consume(TEST_WAIT_FINISH)) ready = 0;
#endif
        if (!ready) COUNT(waiting);
        /* A zero-port race checks for any qualifying finisher. The
           controller branches instead test for laps still to run. */
        zero(m,ALL_DONE,n ? ready : !ready);
        break;
    }
    case 0x9a9c: case 0x9aab: case 0x9ab7:
        if (!r[0xbfe]) COUNT(started);
        result(m,START_DELAY,1);
        break;
    case 0x9abd: zero(m,FIRST_GROUP,!r[0xbed]); break;
    case 0x9ac6: if (i < 4) zero(m,FINISHED,!r[0xef1+i]); break;
    case 0x9acb: if (i < 4) zero(m,ALIVE,!r[0xedf+i]); break;
    case 0x9ad1:
        if (i < 4) {
            COUNT(recorded);
            result(m,FIRST_BIT,rnr_finish_mask(r[0xbed],i,r[0xef1+i],r[0xedf+i]));
        }
        break;
    case 0xbc6a: zero(m,RETIRED,rnr_retired_rank(r[0xe1e]) == 3); break;
    case 0xbc6e: case 0xbc75:
        COUNT(retired);
        result(m,RETIRED,rnr_retired_rank(r[0xe1e]));
        break;
    case 0xbd15:
        COUNT(exits);
        result(m,EXIT_RACE,3);
        break;
    }
}
