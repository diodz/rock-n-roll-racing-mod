/* Only the bot dispatch path enters this routine. The human input path
   for P3/P4 bypasses it even when the navigation flag is still set. */
#include <emscripten/emscripten.h>
#include "rnr_bot_check.h"
#include "rnr_bot.h"
#include "rnr_library.h"

enum { BOT_ALIVE = 60, BOT_LIMIT, BOT_COAST_TIMER, BOT_POWER_TIMER,
       BOT_THROTTLE, BOT_BRAKE, BOT_LATCH, BOT_LEFT, BOT_RIGHT, BOT_JUNCTION };
#ifdef RNR_PHYSICS_CHECK
typedef struct {
    uint32_t cars, destroyed, limited, throttle, brake, coast, left, right,
             anticipation, writes;
} BotStats;
_Static_assert(sizeof(BotStats) == 10 * sizeof(uint32_t), "Update physics-parity.mjs");
static BotStats stats;
EMSCRIPTEN_KEEPALIVE const BotStats *rnr_physics_bots(void) { return &stats; }

/* The full decision is checked after both timers have been updated.
   No saved prediction is ever used to drive the machine. */
static struct {
    unsigned pending, car;
    RnrBotPedals pedals;
    RnrBotTurn turn;
} prediction;
void rnr_bot_restored(void) { prediction.pending = 0; }
void rnr_bot_reset(void) { stats = (BotStats){0}; rnr_bot_restored(); }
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

static void result(JSV10_2Machine *m, unsigned field, uint8_t value) {
    rnr_physics_compare(m,m->cpu.x,field,value,(uint8_t)m->cpu.a);
#ifdef RNR_PHYSICS_NATIVE
    m->cpu.a = (uint16_t)((m->cpu.a & 0xff00u) | value);
    COUNT(writes);
#endif
}

static int junction(const JSV10_2Machine *m, uint8_t cell) {
    return rnr_bot_junction(cell,RNR_BUS_DATA(m->rom,0x3342 + cell),m->wram[0xa99 + cell]);
}

static RnrBotRoad road(const JSV10_2Machine *m, unsigned i) {
    const uint8_t *r = m->wram;
    RnrBotRoad v = {
        .tile = r[0xc35+i], .current = r[0xcb1+i], .next = r[0xca7+i], .alternate = r[0xcad+i]
    };
    if (v.tile >= 12 && v.tile < 20 && v.next != 128 && v.alternate != 128)
        v.junction = (uint8_t)junction(m,v.current);
    return v;
}

/* Only steering needs the next tile. The release reads it once at the
   turn handoff, while diagnostics also predict the turn before braking. */
static RnrBotRoad steering(const JSV10_2Machine *m, unsigned i, RnrBotRoad v) {
    const uint8_t *r = m->wram;
    v.speed = (int8_t)r[0x48+i];
    v.u = r[0xcdd+i];
    v.v = r[0xce1+i];
    v.error = r[0xa57+i];
    v.distance = r[0xcec+2*i];
    if (v.junction)
        v.direct_left = RNR_BUS_DATA(m->rom,0x359f + v.tile);
    uint8_t next = rnr_bot_next(&v);
    v.next_tile = r[0xd35 + next];
    if (v.next_tile >= 8 && v.next_tile < 20) {
        uint8_t step = (uint8_t)(v.current - next + 8);
        uint8_t index = (uint8_t)(RNR_BUS_DATA(m->rom,0x359a + step) + v.next_tile);
        v.next_command = RNR_BUS_DATA(m->rom,0x3562 + index);
        if (v.next_command >= 2 && v.next_command != 4)
            v.next_junction = (uint8_t)junction(m,next);
    }
    return v;
}

#ifdef RNR_PHYSICS_CHECK
static void check_pedals(const JSV10_2Machine *m, unsigned i) {
    const uint8_t *r = m->wram;
    if (prediction.pending && prediction.car == i) {
        RnrBotPedals p = prediction.pedals;
        rnr_physics_compare(m,i,BOT_COAST_TIMER,p.coast,r[0xa7a+i]);
        rnr_physics_compare(m,i,BOT_POWER_TIMER,p.power,r[0xa7e + i]);
        rnr_physics_compare(m,i,BOT_THROTTLE,p.throttle,r[0xa6e + i]);
        rnr_physics_compare(m,i,BOT_BRAKE,p.brake,r[0xa6a+i]);
    }
    if (r[0xa6e + i]) ++stats.throttle;
    else if (r[0xa6a+i]) ++stats.brake;
    else ++stats.coast;
}
#endif

static void turn(JSV10_2Machine *m, unsigned i) {
    RnrBotRoad v = steering(m,i,road(m,i));
    unsigned armed = m->wram[0xa82+i];
    /* An aligned bend clears its latch on entering the lookahead.
       The unarmed, aligned case returns separately without clearing. */
    if (!v.error && v.tile >= 8 && v.tile < 20 && (v.tile < 12 || v.next == 128))
        armed = m->cpu.pc != 0xb2ea;
#ifdef RNR_PHYSICS_CHECK
    if (prediction.pending && prediction.car == i) {
        RnrBotTurn p = prediction.turn;
        rnr_physics_compare(m,i,BOT_LEFT,p.left,m->wram[0xa62+i]);
        rnr_physics_compare(m,i,BOT_RIGHT,p.right,m->wram[0xa66+i]);
        rnr_physics_compare(m,i,BOT_LATCH,p.armed,m->wram[0xa82+i]);
    }
    prediction.pending = 0;
#ifdef RNR_PHYSICS_NATIVE
    if (rnr_physics_test_consume(TEST_TURN)) v.v = 0;
#endif
#endif
    RnrBotTurn t = rnr_bot_turn(&v,(uint8_t)armed);
#ifdef RNR_PHYSICS_CHECK
    if (t.left) ++stats.left;
    if (t.right) ++stats.right;
    if (t.anticipated) ++stats.anticipation;
#endif
    store(m,BOT_LEFT,0xa62+i,t.left);
    store(m,BOT_RIGHT,0xa66+i,t.right);
    store(m,BOT_LATCH,0xa82+i,t.armed);
}

void rnr_bot_before_step(JSV10_2Machine *m) {
    unsigned i = m->cpu.x;
    if (i >= 4) return;
    const uint8_t *r = m->wram;
    int8_t speed = (int8_t)r[0x48+i];
    switch (m->cpu.pc) {
    case 0xb11b:
#ifdef RNR_PHYSICS_CHECK
        ++stats.cars;
        if (!r[0xedf+i]) ++stats.destroyed;
#endif
        flag(m,BOT_ALIVE,JS_P_Z,!r[0xedf+i]);
        break;
    case 0xb157: {
        RnrBotRoad v = road(m,i);
        uint8_t limit = rnr_bot_limit(&v);
#ifdef RNR_PHYSICS_CHECK
        /* Starting a reverse wait loops back here with a fresh timer. */
        if (!prediction.pending) {
            prediction.pending = 1;
            prediction.car = i;
            prediction.pedals = rnr_bot_pedals(speed,limit,r[0xa7a+i],r[0xa7e + i]);
            v = steering(m,i,v);
            prediction.turn = rnr_bot_turn(&v,r[0xa82+i]);
        }
#endif
        store(m,BOT_LIMIT,0xa76+i,limit);
        break;
    }
    case 0xb15a: case 0xb15f: flag(m,BOT_COAST_TIMER,JS_P_Z,!r[0xa7a+i]); break;
    case 0xb163: flag(m,BOT_COAST_TIMER,JS_P_N,speed < 0); break;
    case 0xb175: flag(m,BOT_POWER_TIMER,JS_P_Z,!r[0xa7e + i]); break;
    case 0xb17b: result(m,BOT_POWER_TIMER,RNR_BOT_REVERSE_POWER); break;
    case 0xb180: flag(m,BOT_POWER_TIMER,JS_P_N,speed < 0); break;
    case 0xb184: result(m,BOT_POWER_TIMER,1); break;
    case 0xb18f: result(m,BOT_THROTTLE,1); break;
    case 0xb196: flag(m,BOT_COAST_TIMER,JS_P_N,speed < 0); break;
    case 0xb19a: result(m,BOT_COAST_TIMER,RNR_BOT_REVERSE_WAIT); break;
    case 0xb1a2: {
#if defined(RNR_PHYSICS_NATIVE) && defined(RNR_PHYSICS_CHECK)
        if (rnr_physics_test_consume(TEST_PEDAL)) speed = 64;
#endif
        RnrBotPedals p = rnr_bot_pedals(speed,r[0xa76+i],0,0);
        flag(m,BOT_BRAKE,JS_P_C,p.brake);
        break;
    }
    case 0xb1a9: result(m,BOT_BRAKE,1); break;
#ifdef RNR_PHYSICS_CHECK
    case 0xb1ac:
        if (r[0xa76+i] == 44) ++stats.limited;
        check_pedals(m,i);
        break;
#endif
    case 0xb1fb: case 0xb2c9: case 0xb2d6: case 0xb2e4: case 0xb2ea:
        turn(m,i);
        break;
    case 0xb346:
        flag(m,BOT_JUNCTION,JS_P_Z,junction(m,(uint8_t)m->cpu.y));
        break;
    }
}
