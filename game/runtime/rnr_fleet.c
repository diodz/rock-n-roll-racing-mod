#include "rnr_fleet.h"
#include "rnr_roster.h"
#include <string.h>

/* RNF1, count, four seat IDs, 15 bytes per design. Keep the simulation
   in WRAM: assignments are immutable, purchases are the ordinary career
   levels, and the only live charges are the ones in the race itself. */
typedef struct {
    uint8_t base[5], gain[5], gear[3], armor, armor_gain;
} Design;
_Static_assert(sizeof(Design) == RNR_FLEET_ROW, "RNF1 row");

static Design assigned[4];
static int enabled;

static int valid(const Design *v) {
    static const uint8_t lo[] = {28,96,128,2,16};
    static const uint8_t hi[] = {48,208,232,8,64};
    static const uint8_t max_gain[] = {6,20,14,3,12};
    for (unsigned i = 0; i < 5; ++i)
        if (v->base[i] < lo[i] || v->base[i] > hi[i] || v->gain[i] > max_gain[i]) return 0;
    return (v->gear[0] == 1 || v->gear[0] == 3 || v->gear[0] == 4) &&
           (v->gear[1] == 0 || v->gear[1] == 2 || v->gear[1] == 5) &&
           (v->gear[2] == 6 || v->gear[2] == 7) &&
           v->armor && v->armor + v->armor_gain <= 12;
}

int rnr_fleet_set(const uint8_t *data, size_t size) {
    if (!data && !size) {
        memset(assigned, 0, sizeof assigned);
        enabled = 0;
        return 1;
    }
    if (!data || size < 9 || memcmp(data, "RNF1", 4) || !data[4] || data[4] > RNR_FLEET_MAX ||
        size != 9 + data[4] * sizeof(Design)) return 0;
    Design designs[1 + RNR_FLEET_MAX] = {0};
    memcpy(designs + 1, data + 9, size - 9);
    for (unsigned i = 1; i <= data[4]; ++i)
        if (!valid(&designs[i])) return 0;
    for (unsigned i = 0; i < 4; ++i)
        if (data[5+i] > data[4]) return 0;
    enabled = 0;
    for (unsigned i = 0; i < 4; ++i) {
        assigned[i] = designs[data[5+i]];
        enabled |= data[5+i];
    }
    return 1;
}

unsigned rnr_fleet_gear(unsigned car, unsigned slot, unsigned fallback) {
    return car < 4 && assigned[car].armor && slot < 3 ? assigned[car].gear[slot] : fallback;
}

static unsigned bonus(unsigned level, unsigned gain) {
    return ((level & 3u) * gain + 1u) / 3u;
}

unsigned rnr_fleet_hp(unsigned car, unsigned level) {
    if (car >= 4 || level > 3) return 0;
    return assigned[car].armor + bonus(level, assigned[car].armor_gain);
}

static int human(const RnrMods *mods, const uint8_t *r, unsigned car) {
    /* P3/P4 still have an opponent flag. Only profiles installed on the
       human setup branch qualify, never a boss occupying an absent seat. */
    if (car < 2) return car < r[0xbff] && !r[0xe25 + car];
    return r[0xbff] == 2 && car < mods->seats && mods->profile[car-2].enabled;
}

/* Only active human profiles use the Fleet armor curve. A CPU car can
   occupy a configured seat without owning the player's design. */
unsigned rnr_fleet_human_hp(const RnrMods *mods, const uint8_t *r, unsigned car) {
    if (!enabled || car >= 4 || !rnr_roster_career(r) || !human(mods,r,car)) return 0;
    return rnr_fleet_hp(car,r[0xdfe + car]);
}

static void dealer(const RnrMods *mods, uint8_t *r) {
    /* The native garage borrows the second wallet during extra turns.
       Supply its three equipment labels before it stores the IDs. Thus
       shop names, prices, icons and installed tiers use the selected kit. */
    static const uint8_t label[] = {5,3,4,2,1,0,1,0};
    unsigned car = r[0x33c];
    if (car == 1 && mods->menus.turn) car = mods->menus.turn;
    if (car >= 4 || !assigned[car].armor) return;
    for (unsigned i = 0; i < 3; ++i) r[0x2bd+i] = label[assigned[car].gear[i]];
}

static void grid(const RnrMods *mods, uint8_t *r, unsigned car) {
    static const unsigned stat[] = {0xee5,0xee9,0xed7,0xedb,0xeed};
    static const unsigned level[] = {0xdf6,0xdf6,0xdfa,0xdfa,0xe02};
    const Design *v = &assigned[car];
    /* Before planet modifiers and hero bonuses. Even maximum acceleration
       + engine + hero fits in one byte (208 + 20 + 24). */
    for (unsigned i = 0; i < 5; ++i)
        r[stat[i]+car] = (uint8_t)(v->base[i] + bonus(r[level[i]+car], v->gain[i]));

    for (unsigned i = 0; i < 3; ++i) {
        unsigned address = 0xe33 + 4*i + car, offset = i == 2 ? 6 : 0;
        unsigned old = offset + r[address], id = v->gear[i];
        if (car >= 2) {
            /* The extra profiles store levels by button. Only P1/P2 have
               doubled type-2 capacity when the game fills live charges. */
            unsigned count = 1u + ((mods->profile[car-2].upgrades >> (8+3*i)) & 7u);
            r[0xe6f + 4*id + car] = (uint8_t)(id == 2 ? 2*count : count);
        } else if (old != id && old < 8) {
            /* A password may restore the chassis's original kit. */
            r[0xe6f + 4*id + car] = r[0xe6f + 4*old + car];
        }
        r[address] = (uint8_t)(id - offset);
    }
}

void rnr_fleet_grid(const RnrMods *mods, uint8_t *r, unsigned car) {
    /* Native grids call this only from the human setup path, including
       local Versus. Keep timed career replay in rnr_fleet_step below. */
    if (enabled && car < 4 && assigned[car].armor && human(mods,r,car))
        grid(mods,r,car);
}

void rnr_fleet_step(const RnrMods *mods, JSV10_2Machine *m) {
    if (!enabled) return;
    JSCPU *cpu = &m->cpu;
    uint8_t *r = m->wram;
    if ((cpu->p & (JS_P_M | JS_P_X)) != (JS_P_M | JS_P_X) || !rnr_roster_career(r)) return;
    if (cpu->pbr == 0x81 && cpu->pc == 0x8e32) {
        dealer(mods, r);
        return;
    }
    unsigned car = cpu->x;
    if (car >= 4 || !assigned[car].armor || !human(mods, r, car)) return;
    if (cpu->pbr == 0x92 && cpu->pc == 0xe5f2) {
        grid(mods, r, car);
    } else if (cpu->pbr == 0x80 && (cpu->pc == 0x8ad4 || cpu->pc == 0xe086)) {
        /* Shared by grid health, respawn, and the separate repair path. */
        unsigned hp = rnr_fleet_hp(car, r[0xdfe + car]);
        if (hp) cpu->a = (uint16_t)((cpu->a & 0xff00u) | hp);
    } else if (cpu->pbr == 0x81 && cpu->pc == 0xabeb && r[0xee5 + car] > 48) {
        r[0xee5 + car] = 48;
    }
}
