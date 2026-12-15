/* Read the inputs at each timed branch/store.
   No pending prediction feeds a branch, a store or a checkpoint.
   The check build only observes. The native build always takes the model
   output, even if comparison with the displaced value failed. */
#include <emscripten/emscripten.h>
#include "rnr_contact.h"
#include "rnr_pair.h"
#include "rnr_wall.h"
#include "rnr_vehicle.h"
#include "rnr_library.h"

enum { PAIR_GATE = 16, HOLD, PRIORITY, EXCHANGE_X, EXCHANGE_Y, SEVERITY, SLIDE,
       WALL_GATE, SECTOR, ARC, REFLECTION, DIRECTION, ATTENUATION, REBOUND,
       REBOUND_X, REBOUND_Y, FALL, LANDING, BOUNCE, LAND_X, LAND_Y,
       ROAD_X, ROAD_Y, MAGNITUDE, FINAL_HP, FINAL_HEADING, FINAL_VX, FINAL_VY };
#ifdef RNR_PHYSICS_CHECK
typedef struct {
    uint32_t pairs, contacts, horizontal, vertical, walls, rebounds, falls,
             landings, hard, writes;
} ContactStats;
_Static_assert(sizeof(ContactStats) == 10 * sizeof(uint32_t), "Update contact coverage");

static ContactStats counts;
EMSCRIPTEN_KEEPALIVE const ContactStats *rnr_physics_contacts(void) { return &counts; }
void rnr_contact_reset(void) { counts = (ContactStats){0}; }
#define COUNT(field) (++counts.field)
#else
#define COUNT(field) ((void)0)
#endif

static void flag(JSV10_2Machine *m, unsigned i, unsigned field, unsigned mask, int on) {
    rnr_physics_compare(m, i, field, !!on, !!(m->cpu.p & mask));
#ifdef RNR_PHYSICS_NATIVE
    m->cpu.p = (uint8_t)((m->cpu.p & ~mask) | (on ? mask : 0));
    COUNT(writes);
#endif
}

static void byte(JSV10_2Machine *m, unsigned i, unsigned field, uint8_t *dst, uint8_t value) {
    rnr_physics_compare(m, i, field, value, *dst);
#ifdef RNR_PHYSICS_NATIVE
    *dst = value;
    COUNT(writes);
#endif
}

/* Preserve the hidden accumulator high byte in 8-bit mode. */
static void reg(JSV10_2Machine *m, unsigned i, unsigned field, uint16_t *dst, uint8_t value) {
    rnr_physics_compare(m, i, field, value, (uint8_t)*dst);
#ifdef RNR_PHYSICS_NATIVE
    *dst = (uint16_t)((*dst & 0xff00) | value);
    COUNT(writes);
#endif
}

static int16_t whole(const uint8_t *p) {
    return (int16_t)(p[0] | (unsigned)p[1] << 8);
}

static RnrPairCar pair_car(const uint8_t *r, unsigned i) {
    return (RnrPairCar){
        .x = whole(r+0xdd+3*i), .y = whole(r+0xef+3*i), .z = r[0xa45+i],
        .cooldown = r[0xc8f+i], .hp = r[0xedf+i], .laps = r[0xef1+i]
    };
}

#ifdef RNR_PHYSICS_CHECK
/* Independently check the entire pair response after the timed separation
   and wreck checks. This prediction is diagnostic only. A restored slot
   may begin in the middle of a pair, so discard it on every load. */
static struct {
    unsigned pending, i, j;
    RnrPairCar a, b;
} prediction;

void rnr_contact_restored(void) { prediction.pending = 0; }

static RnrPairCar moving_car(const uint8_t *r, unsigned i) {
    RnrPairCar v = pair_car(r,i);
    v.speed = r[0x48+i];
    v.mass = r[0xef9+i];
    v.heading = r[0xc7a+i];
    v.vx = (int8_t)r[0x80+i];
    v.vy = (int8_t)r[0x84+i];
    return v;
}

static void verify_pair(const JSV10_2Machine *m, unsigned i, const RnrPairCar *v) {
    const uint8_t *r = m->wram;
    rnr_physics_compare(m,i,FINAL_HP,v->hp,r[0xedf+i]);
    rnr_physics_compare(m,i,FINAL_HEADING,v->heading,r[0xc7a+i]);
    rnr_physics_compare(m,i,FINAL_VX,v->vx,(int8_t)r[0x80+i]);
    rnr_physics_compare(m,i,FINAL_VY,v->vy,(int8_t)r[0x84+i]);
    rnr_physics_compare(m,i,HOLD,v->cooldown,r[0xc8f+i]);
    rnr_physics_compare(m,i,SLIDE,v->slip,r[0xcbd+i]);
}
#endif

static void pair_step(JSV10_2Machine *m) {
    uint8_t *r = m->wram;
    unsigned i = r[0xb6d], j = r[0xb6e], pc = m->cpu.pc;
    if (i >= j || j >= 4) return;
    RnrPairGate gate;
    switch (pc) {
    case 0xfd22: gate = RNR_PAIR_COOLDOWN; COUNT(pairs); break;
    case 0xfd27: gate = RNR_PAIR_HP_A; break;
    case 0xfd2c: gate = RNR_PAIR_HP_B; break;
    case 0xfd31: gate = RNR_PAIR_LAPS_A; break;
    case 0xfd36: gate = RNR_PAIR_LAPS_B; break;
    case 0xfd4e: gate = RNR_PAIR_X; break;
    case 0xfd5c: gate = RNR_PAIR_Y; break;
    case 0xfd72: gate = RNR_PAIR_Z; break;
    case 0xfd76:
#ifdef RNR_PHYSICS_CHECK
        ++counts.contacts;
        prediction.i = i;
        prediction.j = j;
        prediction.a = moving_car(r,i);
        prediction.b = moving_car(r,j);
        rnr_pair_resolve(&prediction.a, &prediction.b);
        prediction.pending = 1;
#endif
        reg(m, i, HOLD, &m->cpu.a, RNR_PAIR_HOLD);
        return;
#ifdef RNR_PHYSICS_CHECK
    case 0xfd7f:
        if (prediction.pending) {
            verify_pair(m, prediction.i, &prediction.a);
            verify_pair(m, prediction.j, &prediction.b);
            prediction.pending = 0;
        }
        return;
#endif
    case 0xfdcc:
        reg(m, i, PRIORITY, &m->cpu.a, rnr_pair_priority(r[0x48+i], r[0x48+j]));
        return;
    case 0xfde2: case 0xfe25: {
        int horizontal = pc == 0xfde2;
        int8_t va = (int8_t)r[0xb7f], vb = (int8_t)r[0xb80];
#ifdef RNR_PHYSICS_NATIVE
        if (horizontal && rnr_physics_test_consume(TEST_EXCHANGE)) va = 12;
#endif
        RnrPairAxis out = rnr_pair_axis(va, vb, r[0xef9+i], r[0xef9+j]);
        unsigned field = horizontal ? EXCHANGE_X : EXCHANGE_Y;
        byte(m, i, field, r+0xb81, out.a);
        byte(m, j, field, r+0xb82, out.b);
        if (horizontal) COUNT(horizontal);
        else COUNT(vertical);
        return;
    }
    case 0xfdf6: case 0xfe08: {
        unsigned b = pc == 0xfe08;
        int8_t before = (int8_t)r[0xb7f+b], after = (int8_t)r[0xb81+b];
#ifdef RNR_PHYSICS_NATIVE
        if (!b && rnr_physics_test_consume(TEST_DAMAGE)) before = after;
#endif
        unsigned severity = rnr_pair_severity(before, after);
        reg(m, b ? j : i, SEVERITY, &m->cpu.x, severity);
        return;
    }
    case 0xfe4a:
        reg(m, i, SLIDE, &m->cpu.a, RNR_PAIR_SLIP);
        return;
    default: return;
    }
    RnrPairCar a = pair_car(r,i), b = pair_car(r,j);
#ifdef RNR_PHYSICS_NATIVE
    if (gate == RNR_PAIR_Z && rnr_physics_test_consume(TEST_PAIR)) b.z = (uint8_t)(a.z + 4);
#endif
    int reject = rnr_pair_gate(a,b) == gate;
    flag(m, i, PAIR_GATE, gate >= RNR_PAIR_X ? JS_P_C : JS_P_Z,
         gate == RNR_PAIR_COOLDOWN ? !reject : reject);
}

static void landing_step(JSV10_2Machine *m) {
    const uint8_t *r = m->wram;
    unsigned i = m->cpu.x, pc = m->cpu.pc;
    if (i >= 4) return;
    switch (pc) {
    case 0x9b5c: case 0x9b80: case 0x9b84: case 0x9b8b: {
        RnrLanding kind = rnr_vehicle_landing(r[0xbc5], r[0xbab], r[0xbcb], r[0xbbb],
                                              r[0xbf5], r[0xc35+i]);
        if (pc == 0x9b5c && kind != RNR_AIR) COUNT(landings);
        int on = pc == 0x9b5c ? kind != RNR_AIR : pc == 0x9b80 ? kind != RNR_SOFT :
                 pc == 0x9b84 ? kind == RNR_RISING : kind == RNR_PAD;
        flag(m, i, LANDING, pc == 0x9b8b ? JS_P_Z : JS_P_C, on);
        break;
    }
    case 0x9b8f:
        COUNT(hard);
        reg(m, i, BOUNCE, &m->cpu.a, 10);
        break;
    case 0x9ba2: case 0x9bb5: {
        int x = pc == 0x9ba2;
        int8_t v = (int8_t)r[(x ? 0x80 : 0x84)+i];
#ifdef RNR_PHYSICS_NATIVE
        if (x && rnr_physics_test_consume(TEST_LANDING)) v = 0;
#endif
        reg(m, i, x ? LAND_X : LAND_Y, &m->cpu.a, (uint8_t)rnr_vehicle_dampen(v));
        break;
    }
    }
}

/* The course lookup supplies the cell and its local coordinates. The three
   orientation flags in the library select the swap and two reflections. */
static void orient(JSV10_2Machine *m, unsigned i) {
    uint8_t *r = m->wram;
    unsigned tile = r[0xb9e];
    int swap = RNR_BUS_DATA(m->rom,0x2570 + tile);
    uint8_t x = r[swap ? 0xba5 : 0xba3], y = r[swap ? 0xba3 : 0xba5];
    if (RNR_BUS_DATA(m->rom,0x2583 + tile)) x = (uint8_t)(191 - x);
    if (RNR_BUS_DATA(m->rom,0x2596 + tile)) y = (uint8_t)(191 - y);
    byte(m,i,ROAD_X,r+0xb5a,x);
    byte(m,i,ROAD_Y,r+0xb5b,y);
}

static unsigned normal(const uint8_t *r) {
    return rnr_wall_contact(r[0xb9e], r[0xba3], r[0xba5], r[0xb5a], r[0xb5b], r[0xbc7], r[0xbc8]);
}

static void wall_step(JSV10_2Machine *m) {
    uint8_t *r = m->wram;
    unsigned i = r[0xbd0], pc = m->cpu.pc;
    if (i >= 4) return;
    int carry;
    switch (pc) {
    case 0xa457: flag(m,i,WALL_GATE,JS_P_Z,!r[0xc82+i]); return;
    case 0xa45c: flag(m,i,WALL_GATE,JS_P_Z,!r[0xedf+i]); return;
    case 0xa461: flag(m,i,WALL_GATE,JS_P_Z,!r[0xb4b]); return;
    case 0xa466: flag(m,i,WALL_GATE,JS_P_Z,!r[0xe25+i]); return;
    case 0xa567: orient(m,i); return;
    case 0xa46b: {
        int speed = (int8_t)r[0xb94];
        COUNT(walls);
        byte(m,i,MAGNITUDE,r+0xb6b,(uint8_t)(speed < 0 ? -speed : speed));
        byte(m,i,SECTOR,r+0xb6c,rnr_wall_sector((int8_t)r[0xbc0], (int8_t)r[0xbc1]));
        return;
    }
    case 0xa46e: flag(m,i,WALL_GATE,JS_P_N,r[0xbc7] >= 128); return;
    case 0xa47d: flag(m,i,WALL_GATE,JS_P_N,(uint8_t)(r[0xbc7]-r[0xbc8]) >= 128); return;
    case 0xa481: carry = (uint8_t)(r[0xbc7]-r[0xbc8]) >= 19; break;

    /* Straights, intersections and the two openings of a crossing. */
    case 0xa637: case 0xa6a6:
        carry = normal(r) != 12;
#ifdef RNR_PHYSICS_NATIVE
        if (!carry && rnr_physics_test_consume(TEST_CLEAR))
            carry = rnr_wall_contact(r[0xb9e],r[0xba3],20,r[0xb5a],r[0xb5b],
                                     r[0xbc7],r[0xbc8]) != 12;
#endif
        break;
    case 0xa63b: case 0xa7b3: carry = normal(r) == 13; break;
    case 0xa66d: case 0xa759: carry = normal(r) != 5; break;
    case 0xa671: case 0xa700: carry = normal(r) == 4; break;
    case 0xa6aa: case 0xa75d:
        carry = rnr_wall_junction(r[0xb9e],r[0xba3],r[0xba5]); break;
    case 0xa704: case 0xa7b7:
        carry = !rnr_wall_junction(r[0xb9e],r[0xba3],r[0xba5]); break;
    case 0xa6b1: carry = normal(r) != 9; break;
    case 0xa6b5: case 0xa768: case 0xa84b: carry = normal(r) == 0; break;
    case 0xa70b: case 0xa7be: case 0xa815: carry = normal(r) != 1; break;
    case 0xa70f: case 0xa819: carry = normal(r) == 9; break;
    case 0xa764: case 0xa847: carry = normal(r) != 8; break;
    case 0xa7c2: carry = normal(r) == 8; break;
    case 0xa80c: carry = r[0xba3] >= 20; break;
    case 0xa810: carry = r[0xba3] >= 160; break;

    /* The inner radius, drop and outer radius are tested in this order. */
    case 0xa888: case 0xa942: case 0xa9fc: case 0xaaac:
        carry = !rnr_wall_inner(r[0xb9e],r[0xb5a],r[0xb5b]); break;
    case 0xa88d: case 0xa947: carry = normal(r) == RNR_WALL_FALL; break;
    case 0xa892: case 0xa94c: case 0xaa01: case 0xaab1:
        carry = normal(r) < RNR_WALL_CLEAR; break;
    case 0xabc1:
        reg(m,i,ARC,&m->cpu.y,rnr_wall_arc(r[0xb5a],r[0xb5b]));
        return;
    case 0xabc4:
        COUNT(falls);
        reg(m,i,FALL,&m->cpu.a,normal(r) == RNR_WALL_FALL);
        return;

    /* The hit normal selects three distinct handling tables. Car heading
       and direction of travel need not coincide. */
    case 0xa5d0: {
        COUNT(rebounds);
        unsigned n = normal(r), sector = r[0xb6c];
        if (n >= RNR_WALL_CLEAR) {
            /* Reaching the impact handler implies a solid surface. */
            rnr_physics_compare(m,i,WALL_GATE,0,1);
            return;
        }
        byte(m,i,REFLECTION,r+0xbd8,RNR_BUS_DATA(m->rom,0x2c27 + 32*(n/2) + r[0xc7a+i]));
        reg(m,i,DIRECTION,&m->cpu.a,RNR_BUS_DATA(m->rom,0x2d27 + 16*n + sector));
        reg(m,i,ATTENUATION,&m->cpu.x,RNR_BUS_DATA(m->rom,0x2e27 + 16*n + sector));
        return;
    }
    case 0xa5ee:
        reg(m,i,REBOUND,&m->cpu.a,rnr_wall_speed(r[0xb6b],RNR_BUS_DATA(m->rom,0x2f27 + m->cpu.x)));
        return;
    case 0xa607: case 0xa620: {
        int x = pc == 0xa607;
        int8_t coefficient = (int8_t)RNR_BUS_DATA(m->rom,(x ? 0x2f2c : 0x2f3c) + r[0xb6c]);
#ifdef RNR_PHYSICS_NATIVE
        if (x && rnr_physics_test_consume(TEST_WALL)) coefficient = 0;
#endif
        reg(m,i,x ? REBOUND_X : REBOUND_Y,&m->cpu.a,(uint8_t)rnr_wall_component(r[0xb6b],coefficient));
        return;
    }
    default: return;
    }
    flag(m,i,WALL_GATE,JS_P_C,carry);
}

void rnr_contact_before_step(JSV10_2Machine *m) {
    if (m->cpu.pc >= 0xfd22) pair_step(m);
    else if (m->cpu.pc >= 0xa457) wall_step(m);
    else landing_step(m);
}
