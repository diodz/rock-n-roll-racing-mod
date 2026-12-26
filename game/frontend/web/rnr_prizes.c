#include "rnr_prizes.h"
#include "rnr_career.h"
#include "rnr_fleet.h"
#include "rnr_gameplay.h"
#include "rnr_inventory.h"
#include "rnr_session.h"

enum { PLASMA=1, OIL=2, ROGUE=3, SUNDOG=4, NITRO=6, JETS=7, MAX_CASH=99999999 };

/* A garage holds charges by equipment ID, while extra profiles and
   dealer limits use button order. Keep button order across a swap. */
typedef struct {
    uint32_t cash;
    uint8_t model, armor, gear[3], charges[3];
} Garage;

static unsigned cash(const uint8_t *wallet) {
    unsigned value = 0;
    for (int i = 3; i >= 0; --i) value = value*100 + 10*(wallet[i]>>4) + (wallet[i]&15);
    return value;
}

static void deposit(uint8_t *wallet, unsigned value) {
    for (unsigned i = 0; i < 4; ++i, value /= 100)
        wallet[i] = (uint8_t)((value/10%10)*16 + value%10);
}

static int kit(Garage *g, const uint8_t *codes, const uint8_t *stock, unsigned stride) {
    for (unsigned i = 0; i < 3; ++i) g->gear[i] = rnr_equip_decode(i,codes[i*stride]);
    if (!rnr_equip_valid(g->gear)) return 0;
    for (unsigned i = 0; i < 3; ++i)
        g->charges[i] = stock[stride*rnr_kit_index(codes,stride,g->gear[i],0)];
    return 1;
}

static void install(const Garage *g, uint8_t *codes, uint8_t *stock, unsigned stride) {
    for (unsigned i = 0; i < 3; ++i) codes[i*stride] = rnr_equip_encode(i,g->gear[i]);
    for (unsigned i = 0; i < 3; ++i)
        stock[stride*rnr_kit_index(codes,stride,g->gear[i],0)] = g->charges[i];
}

/* During a manual travel vote, an extra player can be shopping on
   port two. The real P2's current wallet then lives in bank zero. */
static int active(const RnrMenus *u, unsigned seat) {
    return !seat || seat == (u->turn ? u->turn : 1u);
}

static int read_garage(Garage *g, const uint8_t *r, const RnrMods *mods, unsigned seat) {
    if (!r || !mods || mods->seats < 3 || seat >= mods->seats || seat >= 4) return 0;
    const RnrMenus *u = &mods->menus;
    if (active(u,seat)) {
        unsigned port = seat != 0;
        g->cash = cash(r+0xe06+4*port);
        g->model = r[0x2a0+port];
        g->armor = r[0xdfe + port];
        return kit(g,r+0xe33+port,r+0xe6f+port,4);
    }
    const RnrCareer *c = rnr_session_career();
    if (seat == 1 || seat < c->native_count) {
        const uint8_t *bank = u->bank[seat-1];
        g->cash = cash(bank+19);
        g->model = bank[2];
        g->armor = bank[6];
        return kit(g,bank+8,bank+11,1);
    }
    /* A late join has no bank. Its race codes still describe the kit,
       but its saved levels exclude the free first charge. */
    const RnrCareerDriver *d = &c->drivers[seat-2];
    g->cash = d->cash;
    g->model = d->model;
    g->armor = d->levels[2];
    for (unsigned i = 0; i < 3; ++i) {
        g->gear[i] = rnr_equip_decode(i,r[0xe33+4*i+seat]);
        g->charges[i] = d->levels[4+i]+1;
    }
    return rnr_equip_valid(g->gear);
}

static void write_cash(uint8_t *r, RnrMods *mods, unsigned seat, unsigned value) {
    RnrMenus *u = &mods->menus;
    RnrCareer *c = rnr_session_career();
    if (active(u,seat)) deposit(r+0xe06+4*(seat != 0),value);
    else if (seat == 1 || seat < c->native_count) deposit(u->bank[seat-1]+19,value);
    if (seat >= 2) c->drivers[seat-2].cash = value;
}

static void upgrade(const Garage *g, uint8_t *r, RnrMods *mods, unsigned seat, unsigned prize) {
    RnrMenus *u = &mods->menus;
    RnrCareer *c = rnr_session_career();
    if (active(u,seat) || (seat >= 2 && seat >= c->native_count)) {
        unsigned port = active(u,seat) ? seat != 0 : seat;
        if (prize == RNR_PRIZE_ARMOR) r[0xdfe + port] = g->armor;
        else install(g,r+0xe33+port,r+0xe6f+port,4);
    } else {
        uint8_t *bank = u->bank[seat-1];
        if (prize == RNR_PRIZE_ARMOR) bank[6] = g->armor;
        else install(g,bank+8,bank+11,1);
    }
    if (seat >= 2) {
        RnrCareerDriver *d = &c->drivers[seat-2];
        if (prize == RNR_PRIZE_ARMOR) d->levels[2] = g->armor;
        else for (unsigned i = 0; i < 3; ++i) d->levels[4+i] = g->charges[i] ? g->charges[i]-1 : 0;
        mods->profile[seat-2].upgrades = rnr_career_pack(d);
    }
}

static unsigned nitro_slot(const Garage *g, unsigned seat) {
    unsigned slot = 3;
    for (unsigned i = 0; i < 3; ++i) {
        unsigned type = g->gear[i];
        if (type == NITRO) return 3;
        if (rnr_dealer_capacity(seat,g->model,i) < 3) continue;
        if (type == RNR_GRAPPLE || (slot == 3 && type == OIL)) slot = i;
    }
    return slot;
}

unsigned rnr_prize_nitro_slot(const uint8_t *r, const RnrMods *mods, unsigned seat) {
    Garage g;
    return read_garage(&g,r,mods,seat) ? nitro_slot(&g,seat) : 3;
}

/* The Fleet and extra-player grid loaders reinstall factory equipment
   every race. Restore the prize in the same button with its current tier. */
void rnr_prize_grid_nitro(uint8_t *r, unsigned seat, unsigned slot) {
    if (seat >= 4 || slot >= 3) return;
    Garage g = {.model = r[0xdf2+seat]};
    if (!kit(&g,r+0xe33+seat,r+0xe6f+seat,4) ||
        nitro_slot(&g,rnr_fleet_seat(r,seat)) != slot) return;
    if (seat >= 2 && g.gear[slot] == OIL) g.charges[slot] /= 2;
    g.gear[slot] = NITRO;
    install(&g,r+0xe33+seat,r+0xe6f+seat,4);
}

static unsigned weapons(Garage *g, unsigned seat) {
    unsigned upgraded = 0;
    for (unsigned i = 0; i < 3; ++i) {
        unsigned type = g->gear[i], limit = rnr_dealer_capacity(seat,g->model,i);
        if (type != PLASMA && type != ROGUE && type != SUNDOG && type != RNR_MINIGUN && type != RNR_INFERNO && type != JETS)
            continue;
        if (g->charges[i] >= limit) continue;
        g->charges[i] = limit;
        upgraded |= type == JETS ? 2u : 1u;
    }
    return upgraded;
}

unsigned rnr_prize_weapons(const uint8_t *r, const RnrMods *mods, unsigned seat) {
    Garage g;
    return read_garage(&g,r,mods,seat) ? weapons(&g,seat) : 0;
}

static int armor(const Garage *g, const RnrMods *mods, unsigned seat) {
    if (g->armor >= 3) return 0;
    if (rnr_fleet_hp(seat,3)) return rnr_fleet_hp(seat,3) > rnr_fleet_hp(seat,g->armor);
    if (rnr_model_hp(g->model,3)) return rnr_model_hp(g->model,3) > rnr_model_hp(g->model,g->armor);
    if (!mods->assets || !mods->assets->gameplay) return 1;
    const uint8_t *hp = mods->assets->gameplay + RNR_GAMEPLAY_HEALTH;
    return hp[3] > hp[g->armor];
}

unsigned rnr_prize_choices(const uint8_t *r, const RnrMods *mods, unsigned player,
                           unsigned leader, uint8_t prizes[5], uint32_t *steal) {
    Garage g, top;
    *steal = 0;
    if (!read_garage(&g,r,mods,player)) return 0;
    unsigned n = 0;
    prizes[n++] = RNR_PRIZE_CASH;
    if (leader != player && read_garage(&top,r,mods,leader) && top.cash && top.cash <= MAX_CASH-g.cash) {
        *steal = top.cash;
        prizes[n++] = RNR_PRIZE_STEAL;
    }
    if (weapons(&g,player)) prizes[n++] = RNR_PRIZE_WEAPONS;
    if (nitro_slot(&g,player) < 3) prizes[n++] = RNR_PRIZE_NITRO;
    if (armor(&g,mods,player)) prizes[n++] = RNR_PRIZE_ARMOR;
    if (n < 3) prizes[n++] = RNR_PRIZE_50K;
    if (n < 3) prizes[n++] = RNR_PRIZE_35K;
    return n;
}

int rnr_prize_award(uint8_t *r, RnrMods *mods, unsigned player, unsigned leader, unsigned prize) {
    Garage g, top;
    if (!read_garage(&g,r,mods,player)) return 0;
    switch (prize) {
    case RNR_PRIZE_CASH:
    case RNR_PRIZE_35K:
    case RNR_PRIZE_50K: {
        unsigned amount = prize == RNR_PRIZE_CASH ? 75000 : prize == RNR_PRIZE_35K ? 35000 : 50000;
        write_cash(r,mods,player,g.cash > MAX_CASH-amount ? MAX_CASH : g.cash+amount);
        return 1;
    }
    case RNR_PRIZE_STEAL:
        if (leader == player || !read_garage(&top,r,mods,leader) || !top.cash || top.cash > MAX_CASH-g.cash)
            return 0;
        write_cash(r,mods,leader,0);
        write_cash(r,mods,player,g.cash+top.cash);
        return 1;
    case RNR_PRIZE_WEAPONS:
        if (!weapons(&g,player)) return 0;
        break;
    case RNR_PRIZE_NITRO: {
        unsigned slot = nitro_slot(&g,player);
        if (slot >= 3) return 0;
        g.gear[slot] = NITRO;
        g.charges[slot] = 3;
        break;
    }
    case RNR_PRIZE_ARMOR:
        if (!armor(&g,mods,player)) return 0;
        g.armor = 3;
        break;
    default: return 0;
    }
    upgrade(&g,r,mods,player,prize);
    return 1;
}
