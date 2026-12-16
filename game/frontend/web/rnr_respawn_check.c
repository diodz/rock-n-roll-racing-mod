/* Preserve the timing of the two independent car passes. A wreck can
   expire and consume the first tick of its respawn delay on the same pass.
   Each decision reads live state, even on a rollback between the two. */
#include "rnr_physics_check.h"
#include "rnr_respawn.h"
#include "rnr_fleet.h"
#include "rnr_library.h"

enum { RECOVERY_ACTIVE = 220, LAPS, TIMER, READY, CUE, HEALTH, AIRBORNE,
       FLOOR, HEIGHT, MOTION, HEADING, EXPLOSION, EFFECT, PENDING, FALL,
       FALL_SPEED, RETURNING, PATTERN, ROOM, DEBRIS };

#ifdef RNR_PHYSICS_CHECK
#include <emscripten/emscripten.h>
typedef struct {
    uint32_t checks, explosions, expired, delays, cues, respawns, airborne,
             falls, arrivals, debris, rejected, writes;
} RespawnStats;
_Static_assert(sizeof(RespawnStats) == 12 * sizeof(uint32_t), "Update physics-parity.mjs");
static RespawnStats stats;
EMSCRIPTEN_KEEPALIVE const RespawnStats *rnr_physics_respawn(void) { return &stats; }
void rnr_respawn_reset(void) { stats = (RespawnStats){0}; }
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

static void result(JSV10_2Machine *m, unsigned i, unsigned field, uint16_t value) {
    if (m->cpu.p & JS_P_M)
        value = (uint16_t)((m->cpu.a & 0xff00u) | (uint8_t)value);
    rnr_physics_compare(m,i,field,value,m->cpu.a);
#ifdef RNR_PHYSICS_NATIVE
    m->cpu.a = value;
    COUNT(writes);
#endif
}

static void cleared(JSV10_2Machine *m, unsigned i, unsigned base) {
    rnr_physics_compare(m,i,MOTION,0,m->wram[base+i]);
#ifdef RNR_PHYSICS_NATIVE
    m->wram[base+i] = 0;
    COUNT(writes);
#endif
}

static void restore(JSV10_2Machine *m, const RnrMods *mods, unsigned i) {
    const uint8_t *r = m->wram;
    uint8_t timer = r[0xed3+i];
    switch (m->cpu.pc) {
    case 0x9938: flag(m,i,RECOVERY_ACTIVE,JS_P_Z,!r[0xa1a+i]); break;
    case 0x993d: flag(m,i,LAPS,JS_P_Z,!r[0xef1+i]); break;
    case 0x9942: flag(m,i,TIMER,JS_P_Z,!timer); break;
    case 0x9945:
        COUNT(delays);
        result(m,i,TIMER,rnr_respawn_tick(r[0xa1a+i],r[0xef1+i],timer));
        break;
    case 0x9948: flag(m,i,READY,JS_P_Z,!timer); break;
    case 0x994c: flag(m,i,CUE,JS_P_Z,timer == RNR_RESTORE_CUE); break;
    case 0x9951: COUNT(cues); result(m,i,CUE,0); break;
    case 0x9958: {
        /* The live armor table includes gameplay edits. Only an occupied
           custom Fleet seat can override it with a separate armor curve. */
        unsigned hp = 0;
#ifdef RNR_LIBRARY
        hp = rnr_fleet_human_hp(mods,r,i);
#endif
        if (!hp) hp = RNR_BUS_DATA(m->rom,0x213a + r[0xdfe + i]);
#if defined(RNR_PHYSICS_CHECK) && defined(RNR_PHYSICS_NATIVE)
        if (!i && rnr_physics_test_consume(TEST_RESPAWN)) hp = hp == 1 ? 2 : 1;
#endif
        COUNT(respawns);
        result(m,i,HEALTH,(uint8_t)hp);
        break;
    }
    /* Check each clear immediately after its own timed store. */
    case 0x995e: cleared(m,i,0xe5b); break;
    case 0x9960: cleared(m,i,0x80); break;
    case 0x9962: cleared(m,i,0x84); break;
    case 0x9965: cleared(m,i,0xb67); break;
    case 0x9968:
        if (r[0xa1e + i]) COUNT(airborne);
        flag(m,i,AIRBORNE,JS_P_Z,!r[0xa1e + i]);
        break;
    case 0x996d: cleared(m,i,0xa1e); break;
    case 0x9970: cleared(m,i,0xc8a); break;
    case 0x9973: cleared(m,i,0xcc5); break;
    case 0x9976: case 0x99a0: result(m,i,FLOOR,r[0xa4b+i]); break;
    case 0x997c: case 0x997f: case 0x99a3: case 0x99a6:
        result(m,i,HEIGHT,rnr_respawn_height(r[0xa4b+i],m->cpu.pc < 0x999d));
        break;
    case 0x9985: case 0x99ac: cleared(m,i,0xc2d); break;
    case 0x9987: result(m,i,MOTION,RNR_RETURN_LIFT); break;
    case 0x998c: result(m,i,AIRBORNE,1); break;
    case 0x9991: result(m,i,TIMER,RNR_RETURN_DURATION & 255); break;
    case 0x9996: result(m,i,TIMER,RNR_RETURN_DURATION >> 8); break;
    case 0x99af: cleared(m,i,0xc76); break;
    case 0x99c5: {
        uint8_t cell = r[0xc31+i];
        unsigned index = rnr_respawn_heading(cell,r[0xa99+cell]);
        result(m,i,HEADING,RNR_BUS_DATA(m->rom,0x19c9+index));
        break;
    }
    }
}

static void wreck(JSV10_2Machine *m, unsigned i) {
    const uint8_t *r = m->wram;
    uint8_t explosion = r[0xcc1+i], falling = r[0xc82+i];
    switch (m->cpu.pc) {
    case 0x99e6:
        COUNT(checks);
        if (explosion) COUNT(explosions);
        flag(m,i,EXPLOSION,JS_P_Z,!explosion);
        break;
    case 0x99eb: {
        /* The timed decrement leaves its input in A. Supply the countdown
           at the completed store, before deciding the expiration branch. */
        uint8_t remaining = (uint8_t)(m->cpu.a-1);
        rnr_physics_compare(m,i,EXPLOSION,remaining,explosion);
#ifdef RNR_PHYSICS_NATIVE
        m->wram[0xcc1+i] = remaining;
        COUNT(writes);
#endif
        int expired = !remaining;
#if defined(RNR_PHYSICS_CHECK) && defined(RNR_PHYSICS_NATIVE)
        if (!i && expired && rnr_physics_test_consume(TEST_RECOVERY)) expired = 0;
#endif
        if (expired) COUNT(expired);
        flag(m,i,EXPLOSION,JS_P_Z,expired);
        break;
    }
    case 0x99ef: result(m,i,EFFECT,5); break;
    case 0x99f4: result(m,i,EFFECT,1); break;
    case 0x99f9: result(m,i,EFFECT,128); break;
    case 0x99fe: result(m,i,TIMER,RNR_WRECK_DELAY); break;
    case 0x9a07: flag(m,i,PENDING,JS_P_Z,!r[0xed3+i]); break;
    case 0x9a0c: flag(m,i,FALL,JS_P_Z,!r[0xb4b]); break;
    case 0x9a11: case 0x9a27: flag(m,i,FALL,JS_P_Z,!falling); break;
    case 0x9a16: flag(m,i,AIRBORNE,JS_P_Z,!r[0xc7e + i]); break;
    case 0x9a1d: case 0x9f3b: flag(m,i,FALL,JS_P_Z,r[0xc35+i] == RNR_FALL_TILE); break;
    case 0x9a21: result(m,i,FALL,falling ? falling : RNR_FALL_TICKS); break;
    case 0x9a2b: case 0x9a2e: case 0x9a31: case 0x9f3f: case 0x9f42:
        result(m,i,RETURNING,1);
        break;
    case 0x9f08:
        COUNT(falls);
        result(m,i,FALL,rnr_fall_step(falling,r[0x80+i],r[0x84+i]).remaining);
        break;
    case 0x9f0d: result(m,i,AIRBORNE,1); break;
    case 0x9f12: result(m,i,FALL,RNR_FALL_COOLDOWN); break;
    case 0x9f29: result(m,i,FALL_SPEED,rnr_fall_step(falling,r[0x80+i],r[0x84+i]).vx); break;
    case 0x9f30: result(m,i,FALL_SPEED,rnr_fall_step(falling,r[0x80+i],r[0x84+i]).vy); break;
    case 0x9f35: cleared(m,i,0xc76); break;
    }
}

/* The random routine returns the live seed byte, or zero while random
   draws are disabled. Do not advance the generator a second time. */
static uint8_t draw(const uint8_t *r) {
    return (r[0x255] || r[0x256]) ? 0 : r[0x1f46];
}

static void fragments(JSV10_2Machine *m, unsigned i) {
    const uint8_t *r = m->wram;
    unsigned pc = m->cpu.pc;
    switch (pc) {
    case 0x9f48: flag(m,i,EFFECT,JS_P_Z,!r[0xc86+i]); break;
    case 0x9f55: flag(m,i,PATTERN,JS_P_Z,r[0xdf2+i] == 0); break;
    case 0x9f59: flag(m,i,PATTERN,JS_P_Z,r[0xdf2+i] == 1); break;
    case 0x9f5f: result(m,i,PATTERN,rnr_debris_pattern(r[0xdf2+i],draw(r))); break;
    case 0x9f63: case 0x9f69: case 0x9f6f: case 0x9f75:
        result(m,i,PATTERN,RNR_BUS_DATA(m->rom,0x1f78+m->cpu.y+(pc-0x9f63)/6));
        break;
    case 0x9fa6: {
        unsigned used = r[0xf0f] | (r[0xf10] << 8);
        if (used >= RNR_DEBRIS_LIMIT) COUNT(rejected);
        flag(m,i,ROOM,JS_P_C,used >= RNR_DEBRIS_LIMIT);
        break;
    }
    case 0x9fbc: COUNT(debris); result(m,i,DEBRIS,1); break;
    case 0x9fc2: result(m,i,DEBRIS,0x8905); break;
    case 0x9fd0: result(m,i,DEBRIS,rnr_debris_velocity(draw(r))); break;
    case 0x9fe0: result(m,i,DEBRIS,rnr_debris_lift(draw(r))); break;
    case 0x9fec: result(m,i,DEBRIS,128+r[(uint16_t)(m->cpu.d+0x88)]); break;
    case 0x9ff2: result(m,i,DEBRIS,61); break;
    }
}

void rnr_respawn_before_step(JSV10_2Machine *m, const RnrMods *mods) {
    unsigned pc = m->cpu.pc;
    /* The 16-bit allocation routine reuses X for the fragment slot. */
    int allocating = pc >= 0x9fa0 && pc <= 0x9ff8;
    if ((m->cpu.p & (JS_P_M | JS_P_X)) != (allocating ? 0 : (JS_P_M | JS_P_X))) return;
    unsigned i = allocating ? m->wram[0xbd0] : m->cpu.x;
    if (i >= 4) return;
    if (pc == 0xe565) {
        COUNT(arrivals);
        result(m,i,RETURNING,RNR_RETURN_DELAY);
    } else if (pc < 0x99d2) restore(m,mods,i);
    else if (pc < 0x9f45) wreck(m,i);
    else fragments(m,i);
}
