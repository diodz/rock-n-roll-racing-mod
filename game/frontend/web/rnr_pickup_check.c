/* Sample live course strips and driver state at the branches and stores
   that consume them. A replay can resume between the two tile erases,
   two wallet stores or three charge updates without any side state. */
#include "rnr_physics_check.h"
#include "rnr_pickup.h"
#include "rnr_fleet.h"
#include "rnr_gameplay.h"
#include "rnr_roster.h"

enum { ELIGIBLE = 180, WAITING, ALIVE, RACING, HEIGHT, TILE_X, TILE_Y,
       CONTACT, KIND, OIL_GATE, OIL_TIMER, OIL_DIRECTION, OIL_HEADING,
       WALLET, CHARGE_SLOT, CHARGE, REPAIR, CUE, REMOVAL, CLEAR_TILE };
#ifdef RNR_PHYSICS_CHECK
#include <emscripten/emscripten.h>
typedef struct {
    uint32_t checks, scans, contacts, oil, spins, cash, charges, repairs,
             removals, halves, sounds, writes;
} PickupStats;
_Static_assert(sizeof(PickupStats) == 12 * sizeof(uint32_t), "Update physics-parity.mjs");
static PickupStats stats;
EMSCRIPTEN_KEEPALIVE const PickupStats *rnr_physics_pickups(void) { return &stats; }
void rnr_pickup_reset(void) { stats = (PickupStats){0}; }
#define COUNT(field) (++stats.field)
#else
#define COUNT(field) ((void)0)
#endif

static uint16_t word(const uint8_t *p) {
    return (uint16_t)(p[0] | (unsigned)p[1] << 8);
}

static void flag(JSV10_2Machine *m, unsigned field, unsigned mask, int on) {
    rnr_physics_compare(m,m->wram[0xbd0],field,!!on,!!(m->cpu.p & mask));
#ifdef RNR_PHYSICS_NATIVE
    m->cpu.p = (uint8_t)((m->cpu.p & ~mask) | (on ? mask : 0));
    COUNT(writes);
#endif
}

static void result(JSV10_2Machine *m, unsigned field, uint16_t value) {
    if (m->cpu.p & JS_P_M)
        value = (uint16_t)((m->cpu.a & 0xff00u) | (uint8_t)value);
    rnr_physics_compare(m,m->wram[0xbd0],field,value,m->cpu.a);
#ifdef RNR_PHYSICS_NATIVE
    m->cpu.a = value;
    COUNT(writes);
#endif
}

static void scan(JSV10_2Machine *m, unsigned i) {
    const uint8_t *r = m->wram;
    unsigned pc = m->cpu.pc;
    switch (pc) {
    case 0xddf8:
        COUNT(checks);
        flag(m,ELIGIBLE,JS_P_Z,!r[0xc82+i]);
        break;
    case 0xddfd: flag(m,WAITING,JS_P_Z,!r[0xc25+i]); break;
    case 0xde02: flag(m,ALIVE,JS_P_Z,!r[0xedf+i]); break;
    case 0xde07: flag(m,RACING,JS_P_Z,!r[0xef1+i]); break;
    case 0xde12:
        flag(m,HEIGHT,JS_P_C,(uint8_t)(r[0xa45+i]-r[0xa4b+i]) >= 17);
        break;
    case 0xde4b:
        result(m,TILE_X,rnr_pickup_x(word(r+0xdd+3*i)));
        break;
    case 0xde62:
        result(m,TILE_Y,rnr_pickup_y(word(r+0xef+3*i),word(r+0xad9),r[0xa4b+i],
                                      r[0xc82+i],word(r+0x32e)));
        break;
    case 0xde71: case 0xde83: case 0xde96: case 0xdea9: case 0xdeb9: {
        /* Five probes in order: center, left, right, up, down. Only the
           horizontal probes consult ordinary solid tiles for a disabled car. */
        int solid = pc <= 0xde96 && r[0xc82+i];
        int hit = rnr_pickup_contact(r,word(r+0x126a),word(r+0x126c),solid);
        if (hit < 0) return;
        COUNT(scans);
        if (hit) COUNT(contacts);
        flag(m,CONTACT,JS_P_C,hit);
        break;
    }
    case 0xdece: flag(m,ELIGIBLE,JS_P_Z,!r[0xc82+i]); break;
    case 0xded4: result(m,CONTACT,1); break;
    }
}

/* A fresh slide uses one random bit. Repeated contact uses the same
   direction, extends the timer and leaves the random sequence alone. */
static void oil(JSV10_2Machine *m, unsigned i) {
    const uint8_t *r = m->wram;
    switch (m->cpu.pc) {
    case 0xdeec:
        COUNT(oil);
        flag(m,OIL_GATE,JS_P_Z,!r[0xcb9+i]);
        break;
    case 0xdef4: flag(m,OIL_GATE,JS_P_Z,!r[0xc7e + i]); break;
    case 0xdefe: flag(m,OIL_GATE,JS_P_Z,r[0xdf2+i] == 1); break;
    case 0xdf05: flag(m,OIL_GATE,JS_P_Z,!r[0xdf2+i]); break;
    case 0xdf0e: flag(m,OIL_GATE,JS_P_C,r[0x48+i] >= 10); break;
    case 0xdf13: flag(m,OIL_GATE,JS_P_Z,!r[0x13ab+i]); break;
    case 0xdf18: flag(m,OIL_GATE,JS_P_Z,!r[0xcbd+i]); break;
    case 0xdf1c: result(m,OIL_TIMER,10); break;
    case 0xdf28: flag(m,OIL_DIRECTION,JS_P_Z,!(m->cpu.a & 1)); break;
    case 0xdf3c:
        COUNT(spins);
        result(m,OIL_HEADING,rnr_oil_heading(r[0xc7a+i],r[0x13a7+i]));
        break;
    case 0xdf45: result(m,OIL_TIMER,(uint8_t)(r[0xcbd+i]+2)); break;
    }
}

static void identify(JSV10_2Machine *m, unsigned kind, unsigned half) {
    uint16_t tile = m->cpu.a;
#if defined(RNR_PHYSICS_CHECK) && defined(RNR_PHYSICS_NATIVE)
    if (kind == RNR_TILE_REPAIR && !m->wram[0xbd0] && tile == kind+half &&
        rnr_physics_test_consume(TEST_PICKUP)) tile = 0;
#endif
    flag(m,KIND,JS_P_Z,rnr_pickup_kind(tile,kind,half));
}

static void cash(JSV10_2Machine *m, unsigned i, int high) {
    /* The original low-word store has run by the second call. A carry
       into the upper four digits leaves the thousands digit zero. */
    const uint8_t *wallet = m->wram + 0xe06 + 4*i;
    int carry;
    uint16_t amount = rnr_pickup_credit(word(wallet + high*2),high,
                                        high && word(wallet) < 0x1000,&carry);
    result(m,WALLET,amount);
    flag(m,WALLET,JS_P_C,carry);
}

static void rewards(JSV10_2Machine *m, const RnrMods *mods, unsigned i) {
    const uint8_t *r = m->wram;
    unsigned pc = m->cpu.pc;
    switch (pc) {
    case 0xdfc1: case 0xe012: case 0xe079:
        COUNT(sounds);
        result(m,CUE,7);
        break;
    case 0xdfc9:
        COUNT(cash);
        flag(m,WALLET,JS_P_C,i >= 2);
        break;
    case 0xdfd8: case 0xdfe1:
        if (i < 2) cash(m,i,pc == 0xdfe1);
        break;
    case 0xdfef: result(m,CUE,0x99); break;
    case 0xe020: case 0xe036: case 0xe04c: {
        unsigned type = pc == 0xe020 ? 0xe33 : pc == 0xe036 ? 0xe37 : 0xe3b;
        result(m,CHARGE_SLOT,rnr_pickup_slot(r[type+i],(uint8_t)i));
        break;
    }
    case 0xe02b: case 0xe041: case 0xe057: {
        unsigned base = pc == 0xe057 ? 0xea9 : 0xe91;
        if (pc == 0xe057) COUNT(charges);
        result(m,CHARGE,rnr_pickup_charge(r[base+m->cpu.y]));
        break;
    }
    case 0xe086: {
        const uint8_t *health = mods->assets && mods->assets->gameplay && rnr_roster_career(r)
                              ? mods->assets->gameplay + RNR_GAMEPLAY_HEALTH : NULL;
        unsigned fleet = rnr_fleet_human_hp(mods,r,i);
#if defined(RNR_PHYSICS_CHECK) && defined(RNR_PHYSICS_NATIVE)
        if (!i && rnr_physics_test_consume(TEST_REPAIR)) fleet = 1;
#endif
        COUNT(repairs);
        result(m,REPAIR,rnr_pickup_repair(r[0xdfe + i],fleet,health));
        break;
    }
    case 0xe08e: flag(m,CUE,JS_P_C,i >= 2); break;
    case 0xe093: result(m,CUE,0x9a); break;
    }
}

void rnr_pickup_before_step(JSV10_2Machine *m, const RnrMods *mods) {
    unsigned i = m->wram[0xbd0], pc = m->cpu.pc;
    if (i >= 4) return;
    if (pc < 0xded8) { scan(m,i); return; }
    if (pc >= 0xdee4 && pc < 0xdf4d) { oil(m,i); return; }
    switch (pc) {
    case 0xdedd: case 0xdee2: identify(m,RNR_TILE_OIL,pc == 0xdee2); break;
    case 0xdf50: case 0xdf55: identify(m,RNR_TILE_HAZARD,pc == 0xdf55); break;
    case 0xdfb3: case 0xdfb8: identify(m,RNR_TILE_MONEY,pc == 0xdfb8); break;
    case 0xe004: case 0xe009: identify(m,RNR_TILE_CHARGE,pc == 0xe009); break;
    case 0xe06b: case 0xe070: identify(m,RNR_TILE_REPAIR,pc == 0xe070); break;
    case 0xe288:
        COUNT(removals);
        flag(m,REMOVAL,JS_P_Z,!(m->cpu.a & 1));
        break;
    case 0xe2b2:
        COUNT(halves);
        result(m,CLEAR_TILE,0);
        break;
    default:
        if (pc >= 0xdfba && pc <= 0xe093) rewards(m,mods,i);
        break;
    }
}
