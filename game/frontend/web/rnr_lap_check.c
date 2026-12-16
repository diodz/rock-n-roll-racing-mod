/* The mods pass may pre-credit checkpoints for a jump. Read the live
   cursor after that pass and before each timed decision. A replay can
   resume anywhere, including between the two credits for a skipped gate. */
#include <emscripten/emscripten.h>
#include "rnr_physics_check.h"
#include "rnr_lap.h"

enum { LAP_HP = 120, LAP_DISABLED, LAP_REMAINING, LAP_ELAPSED, LAP_CURSOR,
       LAP_MARKER, LAP_MATCH, LAP_SKIP, LAP_WRONG_WAY, LAP_END, LAP_READY,
       LAP_TILE, LAP_LOWER, LAP_UPPER, LAP_COUNT, LAP_FINAL, LAP_RESET, LAP_CREDIT,
       LAP_REVERSE, LAP_WARNING };
#ifdef RNR_PHYSICS_CHECK
typedef struct {
    uint32_t scans, singles, doubles, sentinel, lineChecks, laps, finalLaps, writes;
} LapStats;
_Static_assert(sizeof(LapStats) == 8 * sizeof(uint32_t), "Update physics-parity.mjs");
static LapStats stats;
EMSCRIPTEN_KEEPALIVE const LapStats *rnr_physics_laps(void) { return &stats; }
void rnr_lap_reset(void) { stats = (LapStats){0}; }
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

static void result(JSV10_2Machine *m, unsigned field, uint16_t *reg, uint8_t value) {
    rnr_physics_compare(m,m->cpu.x,field,value,(uint8_t)*reg);
#ifdef RNR_PHYSICS_NATIVE
    *reg = (uint16_t)((*reg & 0xff00u) | value);
    COUNT(writes);
#endif
}

static void reset_byte(JSV10_2Machine *m, unsigned addr) {
    rnr_physics_compare(m,m->cpu.x,LAP_RESET,0,m->wram[addr]);
#ifdef RNR_PHYSICS_NATIVE
    m->wram[addr] = 0;
    COUNT(writes);
#endif
}

static void checkpoint(JSV10_2Machine *m, unsigned i) {
    const uint8_t *r = m->wram;
    unsigned pc = m->cpu.pc;
    uint8_t cursor = r[0xc55];
    switch (pc) {
    case 0xb760: flag(m,LAP_ELAPSED,JS_P_N,r[0xc45+i] >= 128); return;
    case 0xb763:
        result(m,LAP_ELAPSED,&m->cpu.a,rnr_lap_elapsed(r[0xc45+i]));
        return;
    case 0xb76c:
        COUNT(scans);
        flag(m,LAP_CURSOR,JS_P_Z,cursor == RNR_LAP_READY);
        return;
    case 0xb773: flag(m,LAP_MARKER,JS_P_Z,r[0xdb5+cursor] == RNR_LAP_END); return;
    case 0xb785: flag(m,LAP_MARKER,JS_P_Z,r[0xdb6+cursor] == RNR_LAP_END); return;
    case 0xb77e: case 0xb78a: case 0xb777: case 0xb797: {
        uint8_t cell = r[0xb9f];
#if defined(RNR_PHYSICS_NATIVE) && defined(RNR_PHYSICS_CHECK)
        if (pc == 0xb77e && !i && cursor == 0 && cell == r[0xdb5] &&
            rnr_physics_test_consume(TEST_GATE)) cell ^= 1;
#endif
        RnrGate gate = rnr_lap_gate(cursor,cell,r[0xdb5+cursor],r[0xdb6+cursor]);
        /* The two decisions select the timed INC instructions. Each INC
           must remain at its own bus position, including a wrap at 255. */
        if (pc == 0xb77e) flag(m,LAP_MATCH,JS_P_Z,gate.credit == 1);
        else if (pc == 0xb78a) flag(m,LAP_SKIP,JS_P_Z,gate.credit == 2);
        else {
            if (gate.sentinel) COUNT(sentinel);
            else if (gate.credit == 2) COUNT(doubles);
            else if (gate.credit == 1) COUNT(singles);
            if (pc == 0xb797) {
                reset_byte(m,0xc45+i);
                rnr_physics_compare(m,i,LAP_CREDIT,gate.credit,(uint8_t)(m->cpu.y-cursor));
            }
            result(m,LAP_CURSOR,&m->cpu.y,gate.cursor);
        }
        return;
    }
    case 0xb7a3: flag(m,LAP_WRONG_WAY,JS_P_C,cursor >= 2); return;
    case 0xb7a7:
        result(m,LAP_WRONG_WAY,&m->cpu.a,rnr_lap_wrong_way(cursor,r+0xdb5,256));
        return;
    }
}

static void line(JSV10_2Machine *m, unsigned i) {
    const uint8_t *r = m->wram;
    unsigned pc = m->cpu.pc;
    uint8_t tile = r[0xc35+i], cursor = r[0xc55];
    switch (pc) {
    case 0xb5e3: flag(m,LAP_HP,JS_P_Z,!r[0xedf+i]); break;
    case 0xb5e8: flag(m,LAP_DISABLED,JS_P_Z,!r[0xc82+i]); break;
    case 0xb5ed: flag(m,LAP_REMAINING,JS_P_Z,!r[0xbe1]); break;
    case 0xb603:
        if (cursor == RNR_LAP_READY) COUNT(lineChecks);
        flag(m,LAP_READY,JS_P_Z,cursor == RNR_LAP_READY);
        break;
    case 0xb60a: flag(m,LAP_TILE,JS_P_Z,tile == 21); break;
    case 0xb60e: flag(m,LAP_TILE,JS_P_Z,tile == 22); break;
    case 0xb617: case 0xb61b: case 0xb624: case 0xb628: {
        /* The car's prior tile and local position describe the line.
           The newly sampled cell belongs to the checkpoint scan. */
        uint8_t u = r[0xcdd+i], v = r[0xce1+i];
        int upper = pc == 0xb61b || pc == 0xb628;
#if defined(RNR_PHYSICS_NATIVE) && defined(RNR_PHYSICS_CHECK)
        if (upper && !i && rnr_lap_line(cursor,tile,u,v) == RNR_LINE_CROSS &&
            rnr_physics_test_consume(TEST_LINE)) u = v = 255;
#endif
        RnrLine hit = rnr_lap_line(cursor,tile,u,v);
        if (upper) flag(m,LAP_UPPER,JS_P_C,hit == RNR_LINE_LATE);
        else flag(m,LAP_LOWER,JS_P_C,hit != RNR_LINE_EARLY);
        break;
    }
    case 0xb62d: reset_byte(m,0xc55); break;
    case 0xb635: {
        uint8_t laps = r[0xbe1];
#if defined(RNR_PHYSICS_NATIVE) && defined(RNR_PHYSICS_CHECK)
        if (!i && laps == 2 && rnr_physics_test_consume(TEST_LAP)) laps = 1;
#endif
        result(m,LAP_COUNT,&m->cpu.a,rnr_lap_remaining(laps));
        COUNT(laps);
        break;
    }
    case 0xb63a:
        if (r[0xbe1] == 1) COUNT(finalLaps);
        flag(m,LAP_FINAL,JS_P_Z,r[0xbe1] == 1);
        break;
    case 0xb651: reset_byte(m,0xc05+i); break;
    }
}

/* Reverse progress has its own marker. A match moves it even if the
   shared warning timer is still running or the car has been wrecked. */
static void reverse(JSV10_2Machine *m, unsigned i) {
    const uint8_t *r = m->wram;
    uint8_t marker = r[0xc3d+i], cell = r[0xc31+i];
    uint16_t timer = (uint16_t)(r[0x220] | (unsigned)r[0x221] << 8);
    switch (m->cpu.pc) {
    case 0xfb65:
#if defined(RNR_PHYSICS_NATIVE) && defined(RNR_PHYSICS_CHECK)
        if (!i && cell == r[0xdb5+marker] && rnr_physics_test_consume(TEST_REVERSE)) cell ^= 1;
#endif
        flag(m,LAP_REVERSE,JS_P_Z,cell == r[0xdb5+marker]);
        break;
    case 0xfb6b: flag(m,LAP_REVERSE,JS_P_N,(uint8_t)(marker-1) >= 128); break;
    case 0xfb73: result(m,LAP_REVERSE,&m->cpu.a,rnr_reverse_marker(marker,r+0xdb5,256)); break;
    case 0xfb79: flag(m,LAP_WARNING,JS_P_Z,!r[0xedf+i]); break;
    case 0xfb7e: flag(m,LAP_WARNING,JS_P_Z,!(timer & 255)); break;
    case 0xfb83: flag(m,LAP_WARNING,JS_P_Z,rnr_reverse_warning(r[0xedf+i],timer)); break;
    }
}

void rnr_lap_before_step(JSV10_2Machine *m) {
    unsigned i = m->cpu.x, pc = m->cpu.pc;
    if (i >= 4 || (m->cpu.p & (JS_P_M | JS_P_X)) != (JS_P_M | JS_P_X)) return;
    const uint8_t *r = m->wram;
    if (m->cpu.pbr == 0x92) reverse(m,i);
    else if (m->cpu.pbr == 0x81) {
        if (pc == 0xc58a) flag(m,LAP_END,JS_P_N,r[0xdb5+m->cpu.y] >= 128);
        else if (pc == 0xc591)
            result(m,LAP_WRONG_WAY,&m->cpu.a,rnr_lap_wrong_way(0,r+0xdb5,256));
    } else if (pc == 0x92c3) {
        result(m,LAP_CURSOR,&m->cpu.a,r[0xc55]);
    } else if (pc >= 0xb75a) checkpoint(m,i);
    else line(m,i);
}
