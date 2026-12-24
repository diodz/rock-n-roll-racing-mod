#include "rnr_fleet.h"
#include "rnr_inventory.h"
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

/* RNF2 appends five dealer rows to the existing seat designs. An absent
   row inherits the engine defaults. Zero armor inherits the global curve.
   The unmodified RNF1 representation remains valid for older saves. */
typedef struct {
    uint8_t gear[3], armor[4], capacity[3], paints[2];
} Dealer;
_Static_assert(sizeof(Dealer) == RNR_MODEL_ROW, "RNF2 row");
static Dealer dealer[RNR_MODEL_COUNT];

#ifdef RNR_LIBRARY
int rnr_model_valid(unsigned model) {
    return model < RNR_HATCH || (model == RNR_HATCH && dealer[RNR_HATCH].capacity[0]);
}
#endif

static unsigned paint_mask(const Dealer *d) {
    return d->paints[0] | (unsigned)d->paints[1] << 8;
}

static int valid_model(const Dealer *d) {
    if (!rnr_equip_valid(d->gear)) return 0;
    for (unsigned i = 0; i < 3; ++i)
        if (!d->capacity[i] || d->capacity[i] > 7) return 0;
    for (unsigned i = 0; i < 4; ++i)
        if (d->armor[i] > 12 || (!d->armor[0] && d->armor[i]) ||
            (i && d->armor[i] < d->armor[i-1])) return 0;
    unsigned mask = paint_mask(d), choices = 0;
    if (mask & ~0x3fdu) return 0;
    for (; mask; mask &= mask-1) ++choices;
    return choices >= 5;
}

unsigned rnr_model_gear(unsigned model, unsigned slot, unsigned fallback) {
    return model < RNR_MODEL_COUNT && slot < 3 && dealer[model].capacity[0] ?
           dealer[model].gear[slot] : fallback;
}
unsigned rnr_model_hp(unsigned model, unsigned level) {
    return model < RNR_MODEL_COUNT && level < 4 ? dealer[model].armor[level] : 0;
}
unsigned rnr_model_capacity(unsigned model, unsigned slot) {
    return model < RNR_MODEL_COUNT && slot < 3 && dealer[model].capacity[0] ?
           dealer[model].capacity[slot] : 7;
}
unsigned rnr_model_paints(unsigned model) {
    return model < RNR_MODEL_COUNT && dealer[model].capacity[0] ? paint_mask(&dealer[model]) : 0x3du;
}

static int valid(const Design *v) {
    static const uint8_t lo[] = {28,96,128,2,16};
    static const uint8_t hi[] = {48,208,232,8,64};
    static const uint8_t max_gain[] = {6,20,14,3,12};
    for (unsigned i = 0; i < 5; ++i)
        if (v->base[i] < lo[i] || v->base[i] > hi[i] || v->gain[i] > max_gain[i]) return 0;
    return rnr_equip_valid(v->gear) &&
           v->armor && v->armor + v->armor_gain <= 12;
}

int rnr_fleet_set(const uint8_t *data, size_t size) {
    if (!data && !size) {
        memset(assigned, 0, sizeof assigned);
        memset(dealer, 0, sizeof dealer);
        enabled = 0;
        return 1;
    }
    if (!data || size < 9 || data[4] > RNR_FLEET_MAX) return 0;
    /* RNF3 adds the sixth dealer row. Shorter packets clear that offer. */
    const unsigned models = !memcmp(data,"RNF3",4) ? RNR_MODEL_COUNT :
                            !memcmp(data,"RNF2",4) ? RNR_HATCH : 0;
    const size_t end = 9 + data[4] * sizeof(Design);
    if ((!models && (!data[4] || memcmp(data, "RNF1", 4))) ||
        size != end + models * sizeof(Dealer)) return 0;
    Dealer rows[RNR_MODEL_COUNT] = {0};
    if (models) {
        memcpy(rows, data + end, models * sizeof(Dealer));
        for (unsigned i = 0; i < models; ++i)
            if (!valid_model(&rows[i])) return 0;
    }
    Design designs[1 + RNR_FLEET_MAX] = {0};
    memcpy(designs + 1, data + 9, end - 9);
    for (unsigned i = 1; i <= data[4]; ++i)
        if (!valid(&designs[i])) return 0;
    for (unsigned i = 0; i < 4; ++i)
        if (data[5+i] > data[4]) return 0;
    memcpy(dealer, rows, sizeof dealer);
    enabled = 0;
    for (unsigned i = 0; i < 4; ++i) {
        assigned[i] = designs[data[5+i]];
        enabled |= data[5+i];
    }
    return 1;
}

unsigned rnr_dealer_gear(unsigned car, unsigned model, unsigned slot, unsigned fallback) {
    return car < 4 && assigned[car].armor && slot < 3 ? assigned[car].gear[slot] :
           rnr_model_gear(model,slot,fallback);
}

unsigned rnr_dealer_capacity(unsigned car, unsigned model, unsigned slot) {
    return car < 4 && assigned[car].armor ? 7 : rnr_model_capacity(model,slot);
}

unsigned rnr_fleet_seat(const uint8_t *r, unsigned car) {
    /* A solo promotion moves P2's inventory to grid car 0 while P2
       retains the controller and design. RNF2 and RNF3 have dealer rows.
       RNF1 journals must replay their original grid-index assignments. */
    return !car && dealer[0].capacity[0] && r[0xbff] == 1 && r[0x33b] ? 1 : car;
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
    return rnr_fleet_hp(rnr_fleet_seat(r,car),r[0xdfe + car]);
}

static void fleet_dealer(const RnrMods *mods, uint8_t *r) {
    /* The native garage borrows the second wallet during extra turns.
       Supply its three equipment labels before it stores the IDs. Thus
       shop names, prices, icons and installed tiers use the selected kit. */
    unsigned car = r[0x33c];
    if (car == 1 && mods->menus.turn) car = mods->menus.turn;
    car = rnr_fleet_seat(r,car);
    if (car >= 4 || !assigned[car].armor) return;
    for (unsigned i = 0; i < 3; ++i)
        r[0x2bd+i] = rnr_equip_encode(i,rnr_equip_label(assigned[car].gear[i]));
}

static void grid(const RnrMods *mods, uint8_t *r, unsigned car, unsigned seat) {
    static const unsigned stat[] = {0xee5,0xee9,0xed7,0xedb,0xeed};
    static const unsigned level[] = {0xdf6,0xdf6,0xdfa,0xdfa,0xe02};
    const Design *v = &assigned[seat];
    /* Before planet modifiers and hero bonuses. Even maximum acceleration
       + engine + hero fits in one byte (208 + 20 + 24). */
    for (unsigned i = 0; i < 5; ++i)
        r[stat[i]+car] = (uint8_t)(v->base[i] + bonus(r[level[i]+car], v->gain[i]));

    /* Read all three tiers before writing any. A Fleet can swap items
       between buttons, including ones restored by an old password. */
    uint8_t levels[3];
    for (unsigned i = 0; i < 3; ++i) {
        unsigned old = rnr_equip_decode(i,r[0xe33 + 4*i + car]);
        levels[i] = old < RNR_EQUIPMENT_COUNT ? r[0xe6f + 4*rnr_stock_index(r,car,old) + car] : 1;
    }
    for (unsigned i = 0; i < 3; ++i) {
        r[0xe33 + 4*i + car] = (uint8_t)rnr_equip_encode(i,v->gear[i]);
    }
    for (unsigned i = 0; i < 3; ++i) {
        unsigned id = rnr_stock_index(r,car,v->gear[i]);
        if (car >= 2) {
            /* The extra profiles store levels by button. Only P1/P2 have
               doubled type-2 capacity when the game fills live charges. */
            unsigned count = 1u + ((mods->profile[car-2].upgrades >> (8+3*i)) & 7u);
            r[0xe6f + 4*id + car] = (uint8_t)(v->gear[i] == 2 ? 2*count : count);
        } else {
            r[0xe6f + 4*id + car] = levels[i];
        }
    }
}

void rnr_fleet_grid(const RnrMods *mods, uint8_t *r, unsigned car) {
    /* Native grids call this only from the human setup path, including
       local Versus. Keep timed career replay in rnr_fleet_step below. */
    unsigned seat = rnr_fleet_seat(r,car);
    if (enabled && car < 4 && assigned[seat].armor && human(mods,r,car))
        grid(mods,r,car,seat);
}

void rnr_fleet_step(const RnrMods *mods, JSV10_2Machine *m) {
    if (!enabled) return;
    JSCPU *cpu = &m->cpu;
    uint8_t *r = m->wram;
    if ((cpu->p & (JS_P_M | JS_P_X)) != (JS_P_M | JS_P_X) || !rnr_roster_career(r)) return;
    if (cpu->pbr == 0x81 && cpu->pc == 0x8e32) {
        fleet_dealer(mods, r);
        return;
    }
    unsigned car = cpu->x;
    unsigned seat = rnr_fleet_seat(r,car);
    if (car >= 4 || !assigned[seat].armor || !human(mods, r, car)) return;
    if (cpu->pbr == 0x92 && cpu->pc == 0xe5f2) {
        grid(mods, r, car, seat);
    } else if (cpu->pbr == 0x80 && (cpu->pc == 0x8ad4 || cpu->pc == 0xe086)) {
        /* Shared by grid health, respawn, and the separate repair path. */
        unsigned hp = rnr_fleet_hp(seat, r[0xdfe + car]);
        if (hp) cpu->a = (uint16_t)((cpu->a & 0xff00u) | hp);
    } else if (cpu->pbr == 0x81 && cpu->pc == 0xabeb && r[0xee5 + car] > 48) {
        r[0xee5 + car] = 48;
    }
}
