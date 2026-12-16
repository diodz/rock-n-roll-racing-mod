/* X is a byte offset into parallel arrays of 16-bit object fields.
   Allocation, update and retirement are interleaved. In particular a
   new effect in a later slot can advance on the very pass that created it. */
#include "rnr_physics_check.h"
#include "rnr_object_life.h"
#include "rnr_library.h"

enum { ACTIVE = 280, CAPACITY, VACANT, OWNER, TIMER, EXPIRY, STATIONARY,
       SPLIT, HANDLER, FRAME, PALETTE, SIZE, PHASE, LAP, HEALTH, FALLING,
       RANK, TIED, VISIBILITY, RELEASED };
#ifdef RNR_PHYSICS_CHECK
#include <emscripten/emscripten.h>
typedef struct {
    uint32_t checks, live, allocations, full, timers, expiries, releases,
             handlers, frames, effects, writes;
} ObjectLifeStats;
_Static_assert(sizeof(ObjectLifeStats) == 11 * sizeof(uint32_t), "Update physics-parity.mjs");
static ObjectLifeStats stats;
EMSCRIPTEN_KEEPALIVE const ObjectLifeStats *rnr_physics_object_life(void) { return &stats; }
void rnr_object_life_reset(void) { stats = (ObjectLifeStats){0}; }
void rnr_object_count_slot(int live) { ++stats.checks; stats.live += live; ++stats.writes; }
#define COUNT(field) (++stats.field)
#else
#define COUNT(field) ((void)0)
#endif

static uint16_t word(const uint8_t *p) {
    return (uint16_t)(p[0] | (unsigned)p[1] << 8);
}

static uint16_t table(const JSV10_2Machine *m, unsigned address) {
    return (uint16_t)(RNR_BUS_DATA(m->rom,address) | (unsigned)RNR_BUS_DATA(m->rom,address+1) << 8);
}

static void flag(JSV10_2Machine *m, unsigned field, unsigned mask, int on) {
    rnr_physics_compare(m,m->cpu.x/2,field,!!on,!!(m->cpu.p & mask));
#ifdef RNR_PHYSICS_NATIVE
    m->cpu.p = (uint8_t)((m->cpu.p & ~mask) | (on ? mask : 0));
    COUNT(writes);
#endif
}

static void result(JSV10_2Machine *m, unsigned field, uint16_t value) {
    rnr_physics_compare(m,m->cpu.x/2,field,value,m->cpu.a);
#ifdef RNR_PHYSICS_NATIVE
    m->cpu.a = value;
    COUNT(writes);
#endif
}

static void handler(JSV10_2Machine *m, uint16_t next) {
    COUNT(handlers);
    result(m,HANDLER,next);
}

static void frame(JSV10_2Machine *m, uint16_t tile) {
    COUNT(frames);
    result(m,FRAME,tile);
}

static void capacity(JSV10_2Machine *m, int cosmetic) {
    int full = rnr_object_full(word(m->wram+0xf0f),cosmetic);
    if (full) COUNT(full);
    flag(m,CAPACITY,cosmetic ? JS_P_C : JS_P_Z,full);
}

static void allocate(JSV10_2Machine *m) {
    unsigned x = m->cpu.x;
    switch (m->cpu.pc) {
    case 0xd1cd: capacity(m,0); break;
    case 0xd1d7:
        if (x < 2*RNR_OBJECT_SLOTS) {
            int vacant = !word(m->wram+0xf11+x);
            if (vacant) COUNT(allocations);
            flag(m,VACANT,JS_P_Z,vacant);
        }
        break;
    case 0x95d5: result(m,ACTIVE,1); break;
    case 0x95de: result(m,OWNER,m->wram[0xbd0]); break;
    case 0xbb1f: capacity(m,1); break;
    case 0xbb92: handler(m,0x8768); break;
    }
}

static void countdown(JSV10_2Machine *m, unsigned x) {
    unsigned pc = m->cpu.pc;
    unsigned base = pc == 0x86f7 ? 0x1121 : 0x10f1;
    int expired = rnr_object_clock(word(m->wram+base+x)).expired;
    COUNT(timers);
#if defined(RNR_PHYSICS_CHECK) && defined(RNR_PHYSICS_NATIVE)
    if (x == 4 && pc == 0x82aa && expired && rnr_physics_test_consume(TEST_OBJECT_LIFE))
        expired = 0;
#endif
    if (expired) COUNT(expiries);
    flag(m,EXPIRY,JS_P_Z,expired);
}

static void timed(JSV10_2Machine *m, unsigned x) {
    const uint8_t *r = m->wram;
    switch (m->cpu.pc) {
    case 0x829d: case 0x85e8: result(m,TIMER,40); break;
    case 0x82e2: result(m,TIMER,5); break;
    case 0x8311: case 0x8529: result(m,TIMER,50); break;
    case 0x8317: result(m,TIMER,1); break;
    case 0x82aa: case 0x82ef: case 0x8322: case 0x8536: case 0x85f5: case 0x86f7:
        countdown(m,x);
        break;
    case 0x832c: flag(m,STATIONARY,JS_P_Z,!word(r+0x1061+x)); break;
    case 0x8331: flag(m,STATIONARY,JS_P_Z,!word(r+0x1091+x)); break;
    case 0x8336: flag(m,STATIONARY,JS_P_Z,!word(r+0x1121+x)); break;
    case 0x8574: capacity(m,1); break;
    case 0x8588: handler(m,0x86d5); break;
    case 0x8594: frame(m,rnr_object_smoke(0)); break;
    case 0x859a: result(m,PALETTE,0x3b); break;

    /* At 30 ticks the parent loses ownership, then at 20 it can create
       children. Each inherits the live post-decrement age minus one. */
    case 0x8633: flag(m,OWNER,JS_P_Z,rnr_object_clock(word(r+0x10f1+x)).clear_owner); break;
    case 0x8638: result(m,OWNER,RNR_OBJECT_UNOWNED); break;
    case 0x863f: flag(m,SPLIT,JS_P_Z,rnr_object_clock(word(r+0x10f1+x)).split); break;
    case 0x8644: result(m,SPLIT,RNR_OBJECT_CHILDREN); break;
    case 0x865a: handler(m,0x85eb); break;
    case 0x8666: frame(m,word(r+0x11b1+m->cpu.y)); break;
    case 0x866c: result(m,PALETTE,word(r+0x11e1+m->cpu.y)); break;
    case 0x8672: result(m,SIZE,word(r+0x1211+m->cpu.y)); break;
    case 0x8679: result(m,TIMER,(uint16_t)(word(r+0x10f1+m->cpu.y)-1)); break;
    case 0x867f: result(m,OWNER,word(r+0x1151+m->cpu.y)); break;
    case 0x86db: frame(m,table(m,0x8700+word(r+0x125f))); break;
    case 0x86e4: result(m,PHASE,rnr_object_next_phase(word(r+0x125f))); break;
    case 0x86ea: result(m,TIMER,4); break;
    }
}

static void effect(JSV10_2Machine *m, unsigned x) {
    unsigned pc = m->cpu.pc;
    switch (pc) {
    case 0x8713: case 0x876b: frame(m,rnr_object_smoke(0)); break;
    case 0x872e: case 0x878f: frame(m,rnr_object_smoke(1)); break;
    case 0x8749: case 0x87b3: frame(m,rnr_object_smoke(2)); break;
    case 0x87f8: case 0x89cc: frame(m,rnr_object_flash(0,0)); break;
    case 0x8811: frame(m,rnr_object_flash(1,0)); break;
    case 0x881e: frame(m,rnr_object_flash(2,0)); break;
    case 0x882b: frame(m,rnr_object_flash(3,0)); break;
    case 0x8838: frame(m,rnr_object_flash(4,0)); break;
    case 0x8866: frame(m,rnr_object_flash(0,1)); break;
    case 0x887f: frame(m,rnr_object_flash(1,1)); break;
    case 0x888c: frame(m,rnr_object_flash(2,1)); break;
    case 0x87fe: case 0x886c: case 0x89d2: case 0x8c54: result(m,PALETTE,0x3a); break;
    case 0x8804: case 0x8872: case 0x89d8: result(m,SIZE,1); break;
    case 0x88aa: result(m,ACTIVE,1); break;
    case 0x88b0: handler(m,0x88dc); break;
    case 0x88ce: frame(m,0x80); break;
    case 0x88d4: result(m,PALETTE,0x7b); break;
    case 0x8928:
        result(m,PALETTE,table(m,0x8956+rnr_object_debris_index(word(m->wram+0x10f1+x))));
        break;
    case 0x89b9: handler(m,0x87f5); break;
    case 0x8c05: handler(m,0x8c5b); break;
    case 0x8c4e: frame(m,word(m->wram+(uint16_t)(m->cpu.d+0xa0))); break;
    }
}

static void badge(JSV10_2Machine *m, unsigned x) {
    const uint8_t *r = m->wram;
    unsigned i = m->cpu.y;
    if (i >= 4) return;
    switch (m->cpu.pc) {
    case 0x8a95: handler(m,0x8aba); break;
    case 0x8a9b: case 0x8b1d: frame(m,0xa8); break;
    case 0x8aa4: result(m,PALETTE,RNR_BUS_DATA(m->rom,0x8ab8+i)); break;
    case 0x8aae: result(m,OWNER,(uint16_t)i); break;
    case 0x8ac9: flag(m,LAP,JS_P_Z,!r[0xef1+i]); break;
    case 0x8b36: flag(m,HEALTH,JS_P_Z,!r[0xedf+i]); break;
    case 0x8b3e: flag(m,FALLING,JS_P_Z,!r[0xc82+i]); break;
    case 0x8ace: case 0x8aed: {
        RnrObjectBadge b = rnr_object_badge(r[0xedf+i],r[0xc82+i],r[0xc56],word(r+0x1121+x),
                                           r[0xc49+i],r[0xc4d+i],r[0xc51+r[0xc4d+i]]);
        if (m->cpu.pc == 0x8ace) flag(m,VISIBILITY,JS_P_C,b.eligible);
        else flag(m,RANK,JS_P_Z,!b.refresh);
        break;
    }
    case 0x8ad6: flag(m,PHASE,JS_P_Z,!(r[0xc56]&127)); break;
    case 0x8adb: flag(m,TIMER,JS_P_Z,!word(r+0x1121+x)); break;
    case 0x8af2: result(m,TIMER,RNR_BADGE_TICKS); break;
    /* Y now identifies a place, shared by one or more cars. */
    case 0x8b03: flag(m,TIED,JS_P_Z,r[0xc51+i] == 1); break;
    case 0x8b0b: frame(m,RNR_BUS_DATA(m->rom,0x8b44+i)); break;
    }
}

void rnr_object_life_before_step(JSV10_2Machine *m, const RnrMods *mods) {
    (void)mods;
    if (m->cpu.p & (JS_P_M | JS_P_X)) return;
    if (m->cpu.pbr == 0x80) { allocate(m); return; }
    unsigned x = m->cpu.x, pc = m->cpu.pc;
    if (x >= 2*RNR_OBJECT_SLOTS || (x&1)) return;
    switch (pc) {
    case 0x807d: {
        int active = word(m->wram+0xf11+x) != 0;
        COUNT(checks);
        if (active) COUNT(live);
        flag(m,ACTIVE,JS_P_Z,!active);
        break;
    }
    /* Each of these timed three-byte handler stores is followed by a
       return. The continuation starts immediately after that return. */
    case 0x82a3: case 0x82c3: case 0x82e8: case 0x8308: case 0x8352:
    case 0x852f: case 0x8552: case 0x85ee: case 0x8611: case 0x86f0:
    case 0x8719: case 0x8720: case 0x8727: case 0x8734: case 0x873b: case 0x8742:
    case 0x874f: case 0x8756: case 0x875d: case 0x8771: case 0x877b: case 0x8785:
    case 0x8795: case 0x879f: case 0x87a9: case 0x87b9: case 0x87c3: case 0x87cd:
    case 0x880a: case 0x8817: case 0x8824: case 0x8831: case 0x883e:
    case 0x8878: case 0x8885: case 0x8892: case 0x88e4: case 0x890e:
    case 0x8b14: case 0x8b23: case 0x8c61: {
        uint16_t next = (uint16_t)(pc+4);
        if (pc == 0x880a || pc == 0x8878) COUNT(effects);
#if defined(RNR_PHYSICS_CHECK) && defined(RNR_PHYSICS_NATIVE)
        if (pc == 0x8892 && x == 4 && rnr_physics_test_consume(TEST_OBJECT_RELEASE))
            next = 0x8889;
#endif
        handler(m,next);
        break;
    }
    /* Each timed pool decrement and clear has completed. Stale position,
       handler and timer data must survive until the next allocation. */
    case 0x86ff: case 0x8767: case 0x87da: case 0x8848: case 0x889c:
    case 0x8955: case 0x8b2f: case 0x8c6b:
        COUNT(releases);
        rnr_physics_compare(m,x/2,RELEASED,0,word(m->wram+0xf11+x));
#ifdef RNR_PHYSICS_NATIVE
        m->wram[0xf11+x] = m->wram[0xf12+x] = 0;
        COUNT(writes);
#endif
        break;
    default:
        if (pc <= 0x86ea) timed(m,x);
        else if (pc >= 0x8a95 && pc <= 0x8b3e) badge(m,x);
        else effect(m,x);
        break;
    }
}
