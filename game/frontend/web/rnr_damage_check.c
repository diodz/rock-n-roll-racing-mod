/* Supply each branch or store from the live race state. The original bus
   operations retain their ordering, including the two separate health
   writes on a hard collision and the later four-seat underflow sweep. */
#ifdef RNR_PHYSICS_CHECK
#include <emscripten/emscripten.h>
#endif
#include "rnr_physics_check.h"
#include "rnr_damage.h"
#include "rnr_library.h"
#include "rnr_pickup.h"

enum { PAIR_ROTATION = 200, CONTACT_SHIELD, CONTACT_HP, UNDERFLOW, HAZARD_LOCK,
       HAZARD_AIR, IMPACT_LIFT, DAMAGE_ZERO, DAMAGE_SIGN, REMAINING_HP,
       WRECK_FLAG, IMPACT_HEADING, DAMAGE_TIMER, REWARD_SEAT, REWARD_CASH,
       WRECK_FORCED, WRECK_ALIVE, EXPLOSION_TIMER, WRECK_SELECTOR, WRECK_CUE };

#ifdef RNR_PHYSICS_CHECK
typedef struct {
    uint32_t rotations, protectedHits, subtractions, clamps, hazards,
             objects, terrain, forced, wrecks, writes;
} DamageStats;
_Static_assert(sizeof(DamageStats) == 10 * sizeof(uint32_t), "Update physics-parity.mjs");
static DamageStats stats;
EMSCRIPTEN_KEEPALIVE const DamageStats *rnr_physics_damage(void) { return &stats; }
void rnr_damage_reset(void) { stats = (DamageStats){0}; }
#define COUNT(field) (++stats.field)
#else
#define COUNT(field) ((void)0)
#endif

static void flag(JSV10_2Machine *m, unsigned i, unsigned field, unsigned mask, int on) {
    rnr_physics_compare(m,i,field,!!on,!!(m->cpu.p & mask));
#ifdef RNR_PHYSICS_NATIVE
    m->cpu.p = (uint8_t)((m->cpu.p & ~mask) | (on ? mask : 0));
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

static void reward(JSV10_2Machine *m) {
    /* P3 and P4 go through the existing extra-wallet hook at $81:80ca.
       For P1/P2, X is now the byte offset of a packed decimal balance. */
    unsigned offset = m->cpu.x;
    if (offset != 0 && offset != 4) return;
    const uint8_t *wallet = m->wram + 0xe06 + offset;
    unsigned high = m->cpu.pc == 0x80e5;
    /* By the high store, the low word has already been credited. Only a
       wrap through 9999 leaves its thousands digit at zero. */
    unsigned carry = high && wallet[1] < 0x10;
    const uint8_t *p = wallet + 2 * high;
    int carry_out;
    uint16_t value = rnr_pickup_credit((uint16_t)(p[0] | (p[1] << 8)),high,carry,&carry_out);
    rnr_physics_compare(m,offset/4,REWARD_CASH,value,m->cpu.a);
#ifdef RNR_PHYSICS_NATIVE
    m->cpu.a = value;
    COUNT(writes);
#endif
    flag(m,offset/4,REWARD_CASH,JS_P_C,carry_out);
}

static void impact(JSV10_2Machine *m, unsigned i, uint8_t amount) {
    const uint8_t *r = m->wram;
    RnrDamage hit = rnr_damage_hit(r[0xedf+i],amount);
    switch (m->cpu.pc) {
    case 0x80ab: COUNT(objects); flag(m,i,DAMAGE_SIGN,JS_P_N,hit.underflow); break;
    case 0x80ad: flag(m,i,DAMAGE_ZERO,JS_P_Z,!hit.raw); break;
    case 0xdf87: COUNT(hazards); flag(m,i,DAMAGE_ZERO,JS_P_Z,!hit.raw); break;
    case 0xc484: COUNT(terrain); flag(m,i,DAMAGE_ZERO,JS_P_Z,!hit.raw); break;
    case 0xdf89: case 0xc486: flag(m,i,DAMAGE_SIGN,JS_P_N,hit.underflow); break;
    case 0x80af: case 0xdf92: case 0xc48f:
        result(m,i,REMAINING_HP,hit.hp);
        break;
    case 0xdf8d: case 0xc48a:
        result(m,i,WRECK_FLAG,hit.wreck);
        break;
    }
}

static void object_hit(JSV10_2Machine *m, unsigned width) {
    if (!width && (m->cpu.pc == 0x80dc || m->cpu.pc == 0x80e5)) {
        reward(m);
        return;
    }
    unsigned i = m->cpu.y;
    if (width != JS_P_M || i >= 4) return;
    const uint8_t *r = m->wram;
    switch (m->cpu.pc) {
    case 0x80b8: result(m,i,IMPACT_LIFT,rnr_damage_lift(r[0xc76+i])); break;
    case 0x80c3: result(m,i,IMPACT_HEADING,rnr_damage_heading(r[0xc7a+i],2)); break;
    case 0x80cc: flag(m,i,REWARD_SEAT,JS_P_C,(uint8_t)m->cpu.a >= 2); break;
    case 0x80ab: case 0x80ad: case 0x80af:
        impact(m,i,r[(uint16_t)(m->cpu.d + 0x88)]);
        break;
    /* The bonus display has reused the amount scratch byte by now. The
       fatal branch is already taken, so finish only its pending stores. */
    case 0x810b: result(m,i,WRECK_FLAG,1); break;
    case 0x8110: result(m,i,REMAINING_HP,0); break;
    }
}

void rnr_damage_before_step(JSV10_2Machine *m, const RnrMods *mods) {
    (void)mods;
    unsigned pc = m->cpu.pc, width = m->cpu.p & (JS_P_M | JS_P_X);
    if (m->cpu.pbr == 0x81 && pc < 0x8114) {
        object_hit(m,width);
        return;
    }
    if (width != (JS_P_M | JS_P_X)) return;
    unsigned i = pc == 0xff1c || pc == 0xff20 ? m->cpu.y : m->cpu.x;
    if (i >= 4) return;
    const uint8_t *r = m->wram;
    uint8_t hp = r[0xedf+i];
    switch (pc) {
    case 0xfe65:
        /* INC already updated the heading in place. */
        COUNT(rotations);
        result(m,i,PAIR_ROTATION,rnr_damage_heading(r[0xc7a+i],0));
        break;
    case 0xfe6d:
        if (r[0xb6f+i]) COUNT(protectedHits);
        flag(m,i,CONTACT_SHIELD,JS_P_Z,!r[0xb6f+i]);
        break;
    case 0xfe73: {
        uint8_t amount = 1;
#if defined(RNR_PHYSICS_NATIVE) && defined(RNR_PHYSICS_CHECK)
        if (!i && hp && rnr_physics_test_consume(TEST_HEALTH)) amount = 0;
#endif
        COUNT(subtractions);
        result(m,i,CONTACT_HP,rnr_damage_hit(hp,amount).raw);
        break;
    }
    case 0xff1c: flag(m,i,UNDERFLOW,JS_P_N,rnr_damage_hit(hp,0).underflow); break;
    case 0xff20:
        COUNT(clamps);
        result(m,i,UNDERFLOW,rnr_damage_hit(hp,0).hp);
        break;

    /* A hazard lifts the car even if this hit proves fatal. */
    case 0xdf5f: flag(m,i,HAZARD_LOCK,JS_P_Z,!r[0xcb9+i]); break;
    case 0xdf67: flag(m,i,HAZARD_AIR,JS_P_Z,!r[0xc7e + i]); break;
    case 0xdf72: result(m,i,IMPACT_LIFT,rnr_damage_lift(r[0xc76+i])); break;
    case 0xdf77: result(m,i,WRECK_CUE,11); break;
    case 0xdf87: case 0xdf89: case 0xdf8d: case 0xdf92:
        impact(m,i,RNR_HAZARD_DAMAGE);
        break;
    case 0xdf95: flag(m,i,REMAINING_HP,JS_P_Z,!hp); break;

    case 0xc3a2: case 0xc471: flag(m,i,DAMAGE_TIMER,JS_P_Z,!r[0xe4f+i]); break;
    case 0xc3a5: result(m,i,DAMAGE_TIMER,(uint8_t)(r[0xe4f+i]-1)); break;
    case 0xc476: flag(m,i,REMAINING_HP,JS_P_Z,!hp); break;
    case 0xc47d: result(m,i,DAMAGE_TIMER,RNR_TERRAIN_DELAY); break;
    case 0xc484: case 0xc486: case 0xc48a: case 0xc48f:
        impact(m,i,RNR_TERRAIN_DAMAGE);
        break;

    case 0x9a37:
        if (r[0xcc5+i]) COUNT(forced);
        flag(m,i,WRECK_FORCED,JS_P_Z,!r[0xcc5+i]);
        break;
    case 0x9a3c:
#if defined(RNR_PHYSICS_NATIVE) && defined(RNR_PHYSICS_CHECK)
        if (!i && !hp && rnr_physics_test_consume(TEST_WRECK)) hp = 1;
#endif
        flag(m,i,WRECK_ALIVE,JS_P_Z,rnr_damage_wreck(r[0xcc5+i],hp));
        break;
    case 0x9a43:
        COUNT(wrecks);
        result(m,i,EXPLOSION_TIMER,RNR_WRECK_TICKS);
        break;
    case 0x9a58: result(m,i,WRECK_SELECTOR,rnr_damage_next_cue(r[0x1aee])); break;
    case 0x9a5f: result(m,i,WRECK_CUE,RNR_BUS_DATA(m->rom,0x2164 + (r[0x1aee] & 3))); break;
    case 0x9a64: result(m,i,WRECK_CUE,2); break;
    case 0x9a69: result(m,i,WRECK_CUE,9); break;
    }
}
