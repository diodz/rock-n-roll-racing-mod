/* Navigation is updated even when a human has taken over an opponent
   slot. Only the active driver may decide the steering and actions. */
#include <emscripten/emscripten.h>
#include "rnr_physics_check.h"
#include "rnr_navigation.h"
#include "rnr_library.h"

enum { OWNER = 100, STEERING, WAIT, TIMER, HOLD, TARGET, FOLLOW,
       CELL_CHANGED, PREVIOUS, CURRENT, CROSSING, EXIT_CELL, ALTERNATE };
#ifdef RNR_PHYSICS_CHECK
typedef struct {
    uint32_t dispatch[4], automatic[4], headings, delayed, held, paths, changed, crossings, writes;
} NavigationStats;
_Static_assert(sizeof(NavigationStats) == 15 * sizeof(uint32_t), "Update physics-parity.mjs");
static NavigationStats stats;
EMSCRIPTEN_KEEPALIVE const NavigationStats *rnr_physics_navigation(void) { return &stats; }
void rnr_navigation_reset(void) { stats = (NavigationStats){0}; }
#define COUNT(field) (++stats.field)
#define COUNT_IF(field, condition) do { if (condition) ++stats.field; } while (0)
#else
#define COUNT(field) ((void)0)
#define COUNT_IF(field, condition) ((void)0)
#endif

static void zero(JSV10_2Machine *m, unsigned i, unsigned field, int on) {
    rnr_physics_compare(m,i,field,!!on,!!(m->cpu.p & JS_P_Z));
#ifdef RNR_PHYSICS_NATIVE
    m->cpu.p = (uint8_t)((m->cpu.p & ~JS_P_Z) | (on ? JS_P_Z : 0));
    COUNT(writes);
#endif
}

static void result(JSV10_2Machine *m, unsigned i, unsigned field, uint8_t value) {
    rnr_physics_compare(m,i,field,value,(uint8_t)m->cpu.a);
#ifdef RNR_PHYSICS_NATIVE
    m->cpu.a = (uint16_t)((m->cpu.a & 0xff00u) | value);
    COUNT(writes);
#endif
}

static void heading(JSV10_2Machine *m, unsigned i) {
    const uint8_t *r = m->wram;
    uint8_t timer = r[0xa5b+i];
    RnrHeadingMode mode = rnr_heading_mode(timer,r[0xc35+i]);
    switch (m->cpu.pc) {
    case 0xf8b0:
        COUNT_IF(delayed,mode == RNR_WAIT);
        zero(m,i,WAIT,mode != RNR_WAIT);
        break;
    case 0xf8b3: result(m,i,TIMER,(uint8_t)(timer-1)); break;
    case 0xf8bc:
        COUNT_IF(held,mode == RNR_KEEP_HEADING);
        zero(m,i,HOLD,mode == RNR_KEEP_HEADING);
        break;
    case 0xf8ce: {
        uint8_t cell = r[0xc31+i], next = r[0xa99+cell];
#if defined(RNR_PHYSICS_NATIVE) && defined(RNR_PHYSICS_CHECK)
        if (i == 2 && rnr_physics_test_consume(TEST_HEADING)) next = (uint8_t)(cell+1);
#endif
        unsigned index = rnr_heading_index(cell,next);
        result(m,i,TARGET,RNR_BUS_DATA(m->rom,0x78d2 + index));
        COUNT(headings);
        break;
    }
    }
}

static void path(JSV10_2Machine *m, unsigned i) {
    const uint8_t *r = m->wram;
    unsigned pc = m->cpu.pc;
    uint8_t cell = r[0xb9f], tile = r[0xb9e];
    /* The lap pass updates temporary fields. The incoming route history
       remains available in the car until after this routine returns. */
    switch (pc) {
    case 0xb65a: zero(m,i,FOLLOW,!r[0xe25+i]); break;
    case 0xb663:
        COUNT(paths);
        COUNT_IF(changed,cell != r[0xcb1+i]);
        zero(m,i,CELL_CHANGED,cell == r[0xcb1+i]);
        break;
    case 0xb665: result(m,i,PREVIOUS,r[0xcb1+i]); break;
    case 0xb66b: result(m,i,CURRENT,cell); break;
    case 0xb673:
        COUNT_IF(crossings,tile == RNR_CROSSING);
        zero(m,i,CROSSING,tile == RNR_CROSSING);
        break;
    case 0xb67b: case 0xb68c: {
        uint8_t previous = r[0xcb5+i];
#if defined(RNR_PHYSICS_NATIVE) && defined(RNR_PHYSICS_CHECK)
        if (pc == 0xb68c && i == 2 && rnr_physics_test_consume(TEST_CROSSING))
            previous = (uint8_t)(cell-1);
#endif
        RnrPath p = rnr_advance_path(previous,r[0xcb1+i],cell,tile,r[0xa99+cell]);
        rnr_physics_compare(m,i,PREVIOUS,p.previous,r[0xbe5]);
        rnr_physics_compare(m,i,CURRENT,p.current,r[0xbe4]);
        result(m,i,EXIT_CELL,p.next);
        break;
    }
    case 0xb680: case 0xb691: result(m,i,ALTERNATE,RNR_NO_ALTERNATE); break;
    }
}

void rnr_navigation_before_step(JSV10_2Machine *m, const RnrMods *mods) {
    unsigned pc = m->cpu.pc;
    if (pc >= 0xb65a && pc <= 0xb694) {
        /* X doubles as a course index in this routine. */
        if (m->wram[0xbd0] < 4) path(m,m->wram[0xbd0]);
        return;
    }
    unsigned i = m->cpu.x;
    if (i >= 4) return;
    if (pc >= 0xf8b0) heading(m,i);
    else {
        int automatic = rnr_physics_automatic(m,mods,i);
        if (pc == 0xaf63) {
            COUNT(dispatch[i]);
            COUNT_IF(automatic[i],automatic);
            zero(m,i,OWNER,!automatic);
        } else zero(m,i,STEERING,!automatic);
    }
}
