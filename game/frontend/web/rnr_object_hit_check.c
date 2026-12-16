/* Object scans run between a movement update and the damage pass. All
   intermediate state (including the candidate scores) belongs to the
   machine so a rollback can resume in the middle of a scan. */
#include "rnr_physics_check.h"
#include "rnr_object_hit.h"

enum { OWNER = 260, HEALTH, LAPS, OBJECT_X, OBJECT_Y, OBJECT_Z, OVERLAP,
       VICTIM, CONTACT, DAMAGE, REVERSE_X, REVERSE_Y, ACTIVE_TARGET, ELIGIBLE,
       TARGET_X, TARGET_DISTANCE, NEARER, TARGET_READY, TARGET_INDEX, RETARGET };

#ifdef RNR_PHYSICS_CHECK
#include <emscripten/emscripten.h>
typedef struct {
    uint32_t scans, owners, disabled, finished, farX, farY, farZ,
             hits, impacts, reversals, targets, writes;
} ObjectHitStats;
_Static_assert(sizeof(ObjectHitStats) == 12 * sizeof(uint32_t), "Update physics-parity.mjs");
static ObjectHitStats stats;
EMSCRIPTEN_KEEPALIVE const ObjectHitStats *rnr_physics_object_hits(void) { return &stats; }
void rnr_object_hit_reset(void) { stats = (ObjectHitStats){0}; }
#define COUNT(field) (++stats.field)
#else
#define COUNT(field) ((void)0)
#endif

static uint16_t word(const uint8_t *p) {
    return (uint16_t)(p[0] | (unsigned)p[1] << 8);
}

static void flag(JSV10_2Machine *m, unsigned i, unsigned field, unsigned mask, int on) {
    (void)i; (void)field;
    rnr_physics_compare(m,i,field,!!on,!!(m->cpu.p & mask));
#ifdef RNR_PHYSICS_NATIVE
    m->cpu.p = (uint8_t)((m->cpu.p & ~mask) | (on ? mask : 0));
    COUNT(writes);
#endif
}

static void result(JSV10_2Machine *m, unsigned i, unsigned field, uint16_t value) {
    (void)i; (void)field;
    if (m->cpu.p & JS_P_M)
        value = (uint16_t)((m->cpu.a & 0xff00u) | (uint8_t)value);
    rnr_physics_compare(m,i,field,value,m->cpu.a);
#ifdef RNR_PHYSICS_NATIVE
    m->cpu.a = value;
    COUNT(writes);
#endif
}

static RnrObjectCar car(const uint8_t *r, unsigned i) {
    return (RnrObjectCar){word(r+0xdd+3*i),word(r+0xef+3*i),r[0xa45+i],
                          r[0xedf+i],r[0xef1+i]};
}

static RnrObjectPoint point(const uint8_t *r) {
    unsigned offset = word(r+0x1259);
    return (RnrObjectPoint){word(r+0xf73+offset),word(r+0xfd3+offset),
                            word(r+0x1031+word(r+0x1257))};
}

static void axis(JSV10_2Machine *m) {
    /* The scan caller pushes a different set of half-extents for each
       object class. Y is a coordinate offset until the final axis. */
    unsigned pc = m->cpu.pc, i = pc == 0x81e6 ? m->cpu.y : m->cpu.y / 3;
    if (i >= 4) return;
    const uint8_t *r = m->wram;
    const uint8_t *s = r + m->cpu.s;
    RnrObjectPoint limits = {word(s+7),word(s+5),word(s+3)};
    RnrObjectGate gate = rnr_object_overlap(car(r,i),point(r),limits);
    if (pc == 0x81be) {
        if (gate == RNR_HIT_FAR_X) COUNT(farX);
        flag(m,i,OBJECT_X,JS_P_C,gate == RNR_HIT_FAR_X);
    } else if (pc == 0x81d0) {
        if (gate == RNR_HIT_FAR_Y) COUNT(farY);
        flag(m,i,OBJECT_Y,JS_P_C,gate == RNR_HIT_FAR_Y);
    } else {
        if (gate == RNR_HIT_FAR_Z) COUNT(farZ);
        flag(m,i,OBJECT_Z,JS_P_C,gate == RNR_HIT_FAR_Z);
    }
}

static void scan(JSV10_2Machine *m) {
    unsigned pc = m->cpu.pc, i = m->cpu.y;
    if (pc == 0x81be || pc == 0x81d0 || pc == 0x81e6) {
        axis(m);
        return;
    }
    if (pc == 0x816a || pc == 0x819b || pc == 0x8221) {
        flag(m,i,VICTIM,JS_P_Z,i == 4);
        return;
    }
    if (i >= 4) return;
    const uint8_t *r = m->wram;
    uint16_t owner = pc >= 0x8173 && pc <= 0x81a3 ? RNR_HIT_NO_OWNER : word(r+0xb6d);
    RnrObjectGate gate = rnr_object_eligible(i,owner,r[0xedf+i],r[0xef1+i]);
    switch (pc) {
    case 0x8143: case 0x81fa:
        if (!i) COUNT(scans);
        if (gate == RNR_HIT_OWNER) COUNT(owners);
        flag(m,i,OWNER,JS_P_Z,gate == RNR_HIT_OWNER);
        break;
    case 0x814b: case 0x817c: case 0x8202:
        if (pc == 0x817c && !i) COUNT(scans);
        if (gate == RNR_HIT_DISABLED) COUNT(disabled);
        flag(m,i,HEALTH,JS_P_Z,gate == RNR_HIT_DISABLED);
        break;
    case 0x8153: case 0x8184: case 0x820a:
        if (gate == RNR_HIT_FINISHED) COUNT(finished);
        flag(m,i,LAPS,JS_P_Z,gate == RNR_HIT_FINISHED);
        break;
    case 0x8164: case 0x8195: case 0x821b: {
        /* The caller has already popped all three extents at this point. */
        RnrObjectPoint limits = pc == 0x8164 ? RNR_HIT_NORMAL :
                                pc == 0x8195 ? RNR_HIT_REVERSE : RNR_HIT_WIDE;
#if defined(RNR_PHYSICS_CHECK) && defined(RNR_PHYSICS_NATIVE)
        if (pc == 0x8164 && i == 1 && rnr_physics_test_consume(TEST_OBJECT_CONTACT))
            limits.x = 0;
#endif
        int hit = rnr_object_overlap(car(r,i),point(r),limits) == RNR_HIT_OVERLAP;
        if (hit) COUNT(hits);
        flag(m,i,OVERLAP,JS_P_C,hit);
        break;
    }
    }
}

static unsigned selected(const JSV10_2Machine *m) {
    const uint8_t *p = m->wram + m->cpu.d + 0x9c;
    uint16_t scores[4] = {word(p),word(p+2),word(p+4),word(p+6)};
    return rnr_object_nearest(scores);
}

static void target(JSV10_2Machine *m) {
    unsigned pc = m->cpu.pc;
    const uint8_t *r = m->wram;
    if (pc >= 0x8432 && pc <= 0x84e5) {
        /* Four unrolled copies each check the owner, HP and laps, then
           store the X distance and the complete Manhattan distance. */
        unsigned i = (pc - 0x8432) / 0x2e;
        switch ((pc - 0x8432) % 0x2e) {
        case 0: {
            unsigned owner = m->cpu.x;
#if defined(RNR_PHYSICS_CHECK) && defined(RNR_PHYSICS_NATIVE)
            if (!i && owner && rnr_physics_test_consume(TEST_OBJECT_TARGET)) owner = 0;
#endif
            flag(m,i,ELIGIBLE,JS_P_Z,i == owner);
            break;
        }
        case 8: flag(m,i,ELIGIBLE,JS_P_Z,!r[0xedf+i]); break;
        case 16: flag(m,i,ELIGIBLE,JS_P_Z,!r[0xef1+i]); break;
        case 27: result(m,i,TARGET_X,rnr_object_gap(car(r,i).x,point(r).x)); break;
        case 41: result(m,i,TARGET_DISTANCE,rnr_object_distance(car(r,i),point(r))); break;
        }
        return;
    }
    switch (pc) {
    case 0x84ee: case 0x84f7: case 0x8500: {
        unsigned i = 1 + (pc - 0x84ee) / 9;
        uint16_t next = word(r + m->cpu.d + 0x9c + 2*i);
        flag(m,i,NEARER,JS_P_C,next <= m->cpu.a);
        break;
    }
    case 0x850a: flag(m,m->cpu.x,TARGET_READY,JS_P_Z,selected(m) == RNR_HIT_NO_TARGET); break;
    case 0x8510:
        COUNT(targets);
        result(m,m->cpu.a,TARGET_INDEX,(uint16_t)selected(m));
        break;
    }
}

void rnr_object_hit_before_step(JSV10_2Machine *m, const RnrMods *mods) {
    (void)mods;
    unsigned pc = m->cpu.pc, i = m->cpu.y;
    unsigned width = m->cpu.p & (JS_P_M | JS_P_X);
    const uint8_t *r = m->wram;
    if (width == JS_P_M && i < 4) {
        if (pc == 0x88f5) {
            COUNT(reversals);
            result(m,i,REVERSE_X,rnr_object_reverse(r[0x80+i]));
        } else if (pc == 0x88fe) result(m,i,REVERSE_Y,rnr_object_reverse(r[0x84+i]));
        return;
    }
    if (width) return;
    if (pc >= 0x813a && pc <= 0x8226) {
        scan(m);
        return;
    }
    if (pc >= 0x841d && pc <= 0x8519) {
        target(m);
        return;
    }
    switch (pc) {
    case 0x82be: case 0x8303: case 0x834d: case 0x854d: case 0x860c: case 0x88df:
        /* Success returns the first overlapping seat in Y. Exhausting
           the list returns 4 and leaves the previous victim untouched. */
        flag(m,i,CONTACT,JS_P_C,i < 4);
        break;
    case 0x82cf: case 0x835e: case 0x855e: case 0x861d:
        COUNT(impacts);
        result(m,word(r+0x125d),DAMAGE,pc == 0x82cf ? 2 : pc == 0x855e ? 3 : 1);
        break;
    case 0x8377: if (i < 4) flag(m,i,ACTIVE_TARGET,JS_P_Z,!r[0xedf+i]); break;
    case 0x837f: if (i < 4) flag(m,i,ACTIVE_TARGET,JS_P_Z,!r[0xef1+i]); break;
    case 0x831d: case 0x8384: flag(m,0,RETARGET,JS_P_C,selected(m) != RNR_HIT_NO_TARGET); break;
    case 0x8327: {
        unsigned seat = word(r+0x1181+m->cpu.x);
        if (seat < 4) flag(m,seat,ACTIVE_TARGET,JS_P_C,r[0xedf+seat] && r[0xef1+seat]);
        break;
    }
    }
}
