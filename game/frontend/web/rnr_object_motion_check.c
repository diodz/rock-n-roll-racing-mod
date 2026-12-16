/* One coordinate spans two separate timed stores. Reconstruct its incoming
   low word at the second store so a rewind needs no temporary native state. */
#include "rnr_physics_check.h"
#include "rnr_object_motion.h"

enum { SIGN_X = 240, SIGN_Y, X_LOW, X_HIGH, Y_LOW, Y_HIGH, ELEVATION_SIGN,
       ELEVATION, SAMPLE_X, SAMPLE_Y, FLOOR, TRACK_X, TRACK_Y, CLEARANCE_SIGN,
       CLEARANCE_GATE, CLEARANCE_HEIGHT, GROUND, GRAVITY, BOUNCE_GATE, BOUNCE_VELOCITY };

#ifdef RNR_PHYSICS_CHECK
#include <emscripten/emscripten.h>
typedef struct {
    uint32_t integrations, negativeX, negativeY, clamped, samples, tracking,
             clearance, lifted, gravity, bounces, settled, writes;
} ObjectMotionStats;
_Static_assert(sizeof(ObjectMotionStats) == 12 * sizeof(uint32_t), "Update physics-parity.mjs");
static ObjectMotionStats stats;
EMSCRIPTEN_KEEPALIVE const ObjectMotionStats *rnr_physics_object_motion(void) { return &stats; }
void rnr_object_motion_reset(void) { stats = (ObjectMotionStats){0}; }
void rnr_object_count_axis(const JSV10_2Machine *m, unsigned pc, unsigned instructions) {
    unsigned i = m->cpu.x;
    if (pc == 0x8280) {
        if (instructions == 6) ++stats.clamped;
        stats.writes += 2;
    } else {
        if (pc == 0x822a) {
            ++stats.integrations;
            if (m->wram[0x1062+i] & 128) ++stats.negativeX;
        } else if (m->wram[0x1092+i] & 128) ++stats.negativeY;
        stats.writes += 3;
    }
}
#define COUNT(field) (++stats.field)
#else
#define COUNT(field) ((void)0)
#endif

static uint16_t word(const uint8_t *p) {
    return (uint16_t)(p[0] | (unsigned)p[1] << 8);
}

static void flag(JSV10_2Machine *m, unsigned i, unsigned field, unsigned mask, int on) {
    rnr_physics_compare(m,i/2,field,!!on,!!(m->cpu.p & mask));
#ifdef RNR_PHYSICS_NATIVE
    m->cpu.p = (uint8_t)((m->cpu.p & ~mask) | (on ? mask : 0));
    COUNT(writes);
#endif
}

static void result(JSV10_2Machine *m, unsigned i, unsigned field, uint16_t value) {
    if (m->cpu.p & JS_P_M)
        value = (uint16_t)((m->cpu.a & 0xff00u) | (uint8_t)value);
    rnr_physics_compare(m,i/2,field,value,m->cpu.a);
#ifdef RNR_PHYSICS_NATIVE
    m->cpu.a = value;
    COUNT(writes);
#endif
}

static void coordinate(JSV10_2Machine *m, unsigned i, int y_axis, int high) {
    const uint8_t *r = m->wram;
    const uint8_t *p = r + (y_axis ? 0xfd2 : 0xf72) + 2*i;
    uint16_t velocity = word(r + (y_axis ? 0x1091 : 0x1061) + i);
    uint16_t low = word(p);
    if (high) low = (uint16_t)(low - velocity);
#if defined(RNR_PHYSICS_CHECK) && defined(RNR_PHYSICS_NATIVE)
    if (!high && !y_axis && rnr_physics_test_consume(TEST_OBJECT_X)) ++velocity;
#endif
    uint32_t next = rnr_object_coordinate(low | (uint32_t)p[2] << 16,velocity);
    if (high) result(m,i,y_axis ? Y_HIGH : X_HIGH,(uint8_t)(next >> 16));
    else result(m,i,y_axis ? Y_LOW : X_LOW,(uint16_t)next);
}

static void integrate(JSV10_2Machine *m, unsigned i) {
    const uint8_t *r = m->wram;
    switch (m->cpu.pc) {
    case 0x822d:
        COUNT(integrations);
        if (r[0x1062+i] & 128) COUNT(negativeX);
        flag(m,i,SIGN_X,JS_P_N,r[0x1062+i] & 128);
        break;
    case 0x8233: case 0x8246: coordinate(m,i,0,0); break;
    case 0x823d: case 0x8250: coordinate(m,i,0,1); break;
    case 0x8258:
        if (r[0x1092+i] & 128) COUNT(negativeY);
        flag(m,i,SIGN_Y,JS_P_N,r[0x1092+i] & 128);
        break;
    case 0x825e: case 0x8271: coordinate(m,i,1,0); break;
    case 0x8268: case 0x827b: coordinate(m,i,1,1); break;
    case 0x8287: case 0x828c: {
        uint16_t vz = word(r+0x10c1+i);
#if defined(RNR_PHYSICS_CHECK) && defined(RNR_PHYSICS_NATIVE)
        if (m->cpu.pc == 0x828c && rnr_physics_test_consume(TEST_OBJECT_HEIGHT)) ++vz;
#endif
        RnrObjectHeight z = rnr_object_elevate(word(r+0x1031+i),vz);
        if (m->cpu.pc == 0x8287) {
            if (z.clamped) COUNT(clamped);
            flag(m,i,ELEVATION_SIGN,JS_P_N,z.clamped);
        } else result(m,i,ELEVATION,z.height);
        break;
    }
    }
}

static void clearance(JSV10_2Machine *m, unsigned i) {
    const uint8_t *r = m->wram;
    uint16_t z = word(r+0x1031+i), floor = word(r+0x125b);
    /* The caller selects the per-tick descent and adds one for the
       minimum separation. Its scratch word survives both branches. */
    uint16_t margin = word(r+(uint16_t)(m->cpu.d+0x88));
    RnrObjectHeight next = rnr_object_clearance(z,floor,margin);
    switch (m->cpu.pc) {
    case 0x85cc: flag(m,i,CLEARANCE_SIGN,JS_P_N,(uint16_t)(z-floor) & 0x8000); break;
    case 0x85d0: flag(m,i,CLEARANCE_GATE,JS_P_C,!next.clamped); break;
    case 0x85d6: case 0x85e1:
        COUNT(clearance);
        if (next.clamped) COUNT(lifted);
        result(m,i,CLEARANCE_HEIGHT,next.height);
        break;
    }
}

static void track(JSV10_2Machine *m, unsigned i, int y_axis) {
    const uint8_t *r = m->wram;
    unsigned car = word(r+0x1181+i);
    if (car >= 4) return;
    uint16_t position = word(r + (y_axis ? 0xfd3 : 0xf73) + 2*i);
    uint16_t target = word(r + (y_axis ? 0xef : 0xdd) + 3*car);
    uint16_t velocity = word(r + (y_axis ? 0x1091 : 0x1061) + i);
    result(m,i,y_axis ? TRACK_Y : TRACK_X,rnr_object_track(position,target,velocity,y_axis));
    if (y_axis) COUNT(tracking);
}

static void debris(JSV10_2Machine *m, unsigned i) {
    const uint8_t *r = m->wram;
    switch (m->cpu.pc) {
    case 0x891b: case 0x893d: {
        RnrObjectContact contact = rnr_object_contact(word(r+0x1031+i),word(r+0x125b),word(r+0x1121+i));
        if (m->cpu.pc == 0x891b) flag(m,i,GROUND,JS_P_C,contact != RNR_OBJECT_AIR);
        else {
            if (contact == RNR_OBJECT_REST) COUNT(settled);
            flag(m,i,BOUNCE_GATE,JS_P_Z,contact == RNR_OBJECT_BOUNCE);
        }
        break;
    }
    case 0x8932:
        COUNT(gravity);
        result(m,i,GRAVITY,rnr_object_gravity(word(r+0x10c1+i)));
        break;
    case 0x894a:
        COUNT(bounces);
        result(m,i,BOUNCE_VELOCITY,rnr_object_bounce(word(r+0x10c1+i)));
        break;
    }
}

void rnr_object_motion_before_step(JSV10_2Machine *m, const RnrMods *mods) {
    (void)mods;
    const uint8_t *r = m->wram;
    /* Position arrays reserve four bytes per slot. All the other fields
       use two. The dispatcher keeps the word index while X is borrowed. */
    unsigned pc = m->cpu.pc, i = word(r+0x1257);
    if (i >= 48 || (i & 1) || (m->cpu.p & JS_P_X)) return;
    if (pc < 0x813a) {
        switch (pc) {
        case 0x811c: result(m,i,SAMPLE_X,word(r+0xf73+2*i)); break;
        case 0x8122: result(m,i,SAMPLE_Y,word(r+0xfd3+2*i)); break;
        /* The shared native terrain lookup has just sampled these whole
           coordinates. Its returned floor is a byte, even off course. */
        case 0x8136: COUNT(samples); result(m,i,FLOOR,r[0xbab]); break;
        }
    } else if (pc < 0x8290) integrate(m,i);
    else if (pc == 0x83b8 || pc == 0x83e2) track(m,i,pc == 0x83e2);
    else if (pc >= 0x85cc && pc <= 0x85e1) clearance(m,i);
    else if (pc >= 0x891b) debris(m,i);
}
