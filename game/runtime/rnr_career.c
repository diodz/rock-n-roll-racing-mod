#include "rnr_career.h"
#include "rnr_inventory.h"
#include "rnr_models.h"
#include "rnr_roster_limits.h"
#ifdef RNR_LIBRARY
#include "rnr_fleet.h"
#endif
#include <string.h>

_Static_assert(sizeof(RnrCareerDriver) == 21 * 4, "driver view");
_Static_assert(sizeof(RnrCareerMenu) == 6 * 4, "garage view");
_Static_assert(sizeof(RnrCareer) == 69 * 4, "career view");
_Static_assert(RNR_ROSTER_LIMIT < 32, "driver visibility mask shifts by roster size");

/* The first two slots use the original wallets. Extra slots borrow the
   second player's native menu, or use the garage below if they joined late. */
void rnr_career_rules(RnrCareerRules *rules, const uint8_t *gameplay, unsigned hero_count) {
    static const RnrCareerRules stock = {
        RNR_ROSTER, 20000, {10000,7000,4000,0}, {110000,130000,18000,18000,70000},
        {{40000,70000,110000},{30000,50000,70000},{24000,48000,64000},{20000,40000,60000}},
        {20000,14000,20000,20000,20000,24000,24000,6000}, {10,16,25,28,28,28}, 0
    };
    *rules = stock;
    if (hero_count >= RNR_ROSTER && hero_count <= RNR_ROSTER_LIMIT) rules->hero_count = hero_count;
    if (!gameplay) return;
    /* Kind 5 packs store prices in thousands and targets in hundreds. */
    rules->starting_cash = 1000u * gameplay[0];
    for (unsigned i = 0; i < 4; ++i) {
        rules->prizes[i] = 1000u * gameplay[1+i];
        for (unsigned j = 0; j < 3; ++j) rules->costs[i][j] = 1000u * gameplay[10+3*i+j];
    }
    for (unsigned i = 0; i < 5; ++i) rules->prices[i] = 1000u * gameplay[5+i];
    for (unsigned i = 0; i < 8; ++i) rules->charges[i] = 1000u * gameplay[22+i];
    for (unsigned i = 0; i < 6; ++i) rules->targets[i] = gameplay[121+i];
}

int rnr_career_hide(RnrCareerRules *rules, uint32_t hidden) {
    if (rules->hero_count < RNR_ROSTER || rules->hero_count > RNR_ROSTER_LIMIT ||
        hidden >= (UINT32_C(1) << rules->hero_count) - 1) return 0;
    rules->hidden = hidden;
    return 1;
}

unsigned rnr_career_player_limit(const RnrCareerRules *rules) {
    unsigned visible = rules->hero_count;
    for (uint32_t mask = rules->hidden; mask; mask &= mask-1) --visible;
    return visible < 4 ? visible : 4;
}

void rnr_career_init(RnrCareer *c, const RnrCareerRules *rules) {
    memset(c, 0, sizeof(*c));
    c->champion = c->results = -1;
    for (unsigned i = 0; i < 2; ++i) {
        RnrCareerDriver *d = &c->drivers[i];
        d->hero = d->model = d->paint = -1;
        d->cash = rules->starting_cash;
    }
}

uint32_t rnr_career_pack(const RnrCareerDriver *d) {
    static const uint8_t shifts[] = {0,2,4,6,8,11,14};
    uint32_t levels = 0;
    for (unsigned i = 0; i < 7; ++i) levels |= d->levels[i] << shifts[i];
    return levels;
}

/* A new driver can still buy an entry car on later planets. */
static unsigned inventory(const RnrCareer *c, const RnrCareerDriver *d, unsigned cars[RNR_MODEL_COUNT]) {
    unsigned start = c->planet < 2 ? 2 : c->planet < 4 ? 3 : 4;
    unsigned n = 0;
    if (d->model < 0) {
        for (unsigned i = 2; i < start; ++i) cars[n++] = i;
    }
    for (unsigned i = 0; i < 3; ++i) cars[n++] = (start + i) % 5;
    if (rnr_model_valid(RNR_HATCH)) cars[n++] = RNR_HATCH;
    return n;
}

static unsigned parts_for(const RnrCareerDriver *d, unsigned parts[7]) {
    unsigned n = 0;
    if (!rnr_model_valid(d->model)) return 0;
    for (unsigned i = 0; i < 7; ++i) {
        if ((i == 1 && d->model < 2) || (i == 3 && d->model == 1)) continue;
        parts[n++] = i;
    }
    return n;
}

static int valid_cursor(const RnrCareer *c, const RnrCareerRules *rules, unsigned index) {
    const RnrCareerDriver *d = &c->drivers[index];
    const RnrCareerMenu *m = &c->menus[index];
    unsigned items[7];
    if (m->confirm > 1 || m->native > 1 || m->message > RNR_MSG_INSTALLED ||
        (m->message == RNR_MSG_INSTALLED && m->value > 6)) return 0;
    if (m->native) return m->page == RNR_PAGE_READY && index + 2 < c->native_count;
    if (m->confirm && m->page != RNR_PAGE_CARS && m->page != RNR_PAGE_PARTS) return 0;
    switch (m->page) {
    case RNR_PAGE_HERO: return m->choice < rules->hero_count && !(rules->hidden & rnr_hero_bit(m->choice));
    case RNR_PAGE_CARS: return d->hero >= 0 && m->choice < inventory(c,d,items);
    case RNR_PAGE_GARAGE: return d->model >= 0 && m->choice < 3;
    case RNR_PAGE_PARTS: return d->model >= 0 && m->choice <= parts_for(d,items);
    case RNR_PAGE_READY: return d->model >= 0;
    default: return 0;
    }
}

int rnr_career_valid(const RnrCareer *c, const RnrCareerRules *rules) {
    if (!c || !rules || rules->hero_count < RNR_ROSTER || rules->hero_count > RNR_ROSTER_LIMIT) return 0;
    if (c->menu_count > 2 || c->has_round > 1 || c->planet > 5 || c->division > 1 ||
        c->race > 256 || c->original_heroes[0] > 255 || c->original_heroes[1] > 255 ||
        c->entrants == 1 || c->entrants > 4 || c->pre_grid > 1 ||
        (c->native_count && c->native_count != 3 && c->native_count != 4) ||
        (c->turn && (c->turn < 2 || c->turn >= c->native_count)) || c->phase > 3 ||
        c->results < -1 || c->results > 1 || c->champion < -1 ||
        c->champion >= (int32_t)rules->hero_count) return 0;
    if ((c->pre_grid && !c->has_round) || (c->menu_count && !c->pre_grid)) return 0;
    for (unsigned i = 0; i < 2; ++i) {
        const RnrCareerDriver *d = &c->drivers[i];
        if (d->hero < -1 || d->hero >= (int32_t)rules->hero_count ||
            (d->model != -1 && !rnr_model_valid(d->model)) || (d->model >= 0 && d->hero < 0) ||
            d->paint < -1 || d->paint > 255 || d->points > 56 ||
            d->has_last > 1 || d->last_rank > 3 || d->last_points > 4) return 0;
        for (unsigned j = 0; j < 7; ++j)
            if (d->levels[j] > (j < 4 ? 3u : 6u)) return 0;
        if (i < c->menu_count && !valid_cursor(c,rules,i)) return 0;
    }
    return 1;
}

/* Only committed picks reserve heroes. Keep an absent driver's selection
   reserved as well, so they can rejoin without losing their car. */
static uint32_t taken(const RnrCareer *c, unsigned index) {
    return rnr_hero_bit(c->original_heroes[0]) | rnr_hero_bit(c->original_heroes[1]) |
           rnr_hero_bit((unsigned)c->drivers[1-index].hero);
}

static unsigned next_choice(unsigned choice, unsigned n, int delta) {
    return (choice + (delta < 0 ? n - 1 : 1u)) % n;
}

unsigned rnr_career_choice(const RnrCareerRules *rules, uint32_t occupied, unsigned start, int delta) {
    unsigned n = rules->hero_count, id = start % n;
    for (unsigned i = 0; i < n; ++i) {
        if (!((occupied | rules->hidden) & rnr_hero_bit(id))) return id;
        id = next_choice(id,n,delta);
    }
    return n;
}

static void go(RnrCareerMenu *m, unsigned page, unsigned choice) {
    memset(m, 0, sizeof(*m));
    m->page = page;
    m->choice = choice;
}

static void close_if_ready(RnrCareer *c) {
    for (unsigned i = 0; i < c->menu_count; ++i)
        if (c->menus[i].page != RNR_PAGE_READY) return;
    memset(c->menus, 0, sizeof(c->menus));
    c->menu_count = 0;
}

void rnr_career_resize(RnrCareer *c, const RnrCareerRules *rules, unsigned seats, const uint8_t *ram) {
    if (!c->pre_grid || seats < 2 || seats > 4 || c->menu_count > 2) return;
    if (ram) {
        c->original_heroes[0] = ram[0x29c];
        c->original_heroes[1] = ram[0x29d];
    }
    c->entrants = seats;
    /* Earlier saves left preview heroes set after Back. */
    unsigned previous = c->menu_count;
    for (unsigned i = 0; i < previous; ++i)
        if (c->menus[i].page == RNR_PAGE_HERO) c->drivers[i].hero = -1;
    c->menu_count = seats - 2;
    for (unsigned i = 0; i < 2; ++i) {
        RnrCareerMenu *m = &c->menus[i];
        const RnrCareerDriver *d = &c->drivers[i];
        if (i >= c->menu_count) {
            memset(m, 0, sizeof(*m));
        } else if (i + 2 < c->native_count) {
            go(m,RNR_PAGE_READY,0);
            m->native = 1;
        } else if (i >= previous) {
            if (d->hero < 0) go(m,RNR_PAGE_HERO,i+2);
            else go(m,d->model < 0 ? RNR_PAGE_CARS : RNR_PAGE_GARAGE,0);
        }
    }
    for (unsigned i = 0; i < c->menu_count; ++i) {
        RnrCareerMenu *m = &c->menus[i];
        if (m->page == RNR_PAGE_HERO) m->choice = rnr_career_choice(rules,taken(c,i),m->choice,1);
    }
    close_if_ready(c);
}

void rnr_career_begin(RnrCareer *c, const RnrCareerRules *rules, unsigned seats, const uint8_t *ram) {
    if (seats < 2 || seats > 4 || !ram) return;
    c->has_round = 1;
    c->planet = ram[0x299] < 6 ? ram[0x299] : 5;
    c->division = ram[0x29a] != 0;
    c->race = ram[0x29b]+1u;
    c->target = rules->targets[c->planet];
    c->pre_grid = 1;
    c->menu_count = 0;
    rnr_career_resize(c,rules,seats,ram);
    c->drivers[0].bonus = c->drivers[1].bonus = 0;
}

int rnr_career_podium(const uint8_t *ram) {
    unsigned seen = 0;
    if (ram[0x355] != 0x12 || ram[0x356] != 6) return 0;
    /* Only the finalized podium has a complete permutation including DNFs. */
    for (unsigned car = 0; car < 4; ++car) {
        unsigned rank = ram[0xc39+car];
        if (rank > 3 || (seen & (1u << rank))) return 0;
        seen |= 1u << rank;
    }
    return 1;
}

int rnr_career_complete(RnrCareer *c, const RnrCareerRules *rules, const uint8_t *ram, unsigned retired) {
    static const uint8_t points[] = {4,2,1,0};
    if (c->entrants < 2 || c->entrants > 4 || !rnr_career_podium(ram)) return 0;
    for (unsigned car = 2; car < c->entrants; ++car) {
        RnrCareerDriver *d = &c->drivers[car-2];
        unsigned rank = ram[0xc39+car];
        unsigned quit = (retired >> car) & 1u;
        d->last_prize = quit ? 0 : rules->prizes[rank];
        d->cash += d->last_prize;
        d->total += points[rank];
        d->points += points[rank];
        d->wins += (rank == 0);
        ++d->races;
        d->has_last = 1;
        d->last_rank = rank;
        d->last_points = points[rank];
        d->last_bonus = d->bonus;
    }
    c->entrants = c->pre_grid = 0;
    return 1;
}

/* Return true when the caller should publish a new view to the browser. */
int rnr_career_navigate(RnrCareer *c, const RnrCareerRules *rules, unsigned index, uint16_t pressed) {
    return rnr_career_navigate_kit(c,rules,index,pressed,0);
}

int rnr_career_navigate_kit(RnrCareer *c, const RnrCareerRules *rules, unsigned index, uint16_t pressed, unsigned nitro) {
    static const uint8_t equipment[5][3] = {{3,5,6},{4,5,6},{1,2,7},{1,2,7},{3,0,6}};
    if (index >= c->menu_count || c->menu_count > 2 || !(pressed & 0x8f80) ||
        c->menus[index].native || !valid_cursor(c,rules,index)) return 0;
    RnrCareerDriver *d = &c->drivers[index];
    RnrCareerMenu *m = &c->menus[index];
    unsigned page = m->page, choice = m->choice;
    int delta = pressed & 0xa00 ? -1 : pressed & 0x500 ? 1 : 0;
    if (page == RNR_PAGE_READY) {
        if (!(pressed & 0x80)) return 0;
        go(m,RNR_PAGE_GARAGE,0);
        return 1;
    }
    if (pressed & 0x80) {
        if (m->confirm) go(m,page,choice);
        else if (page == RNR_PAGE_PARTS || (page == RNR_PAGE_CARS && d->model >= 0))
            go(m,RNR_PAGE_GARAGE,0);
        else if (page == RNR_PAGE_CARS) {
            go(m,RNR_PAGE_HERO,(unsigned)d->hero);
            d->hero = -1;
        }
        return 1;
    }
    unsigned cars[RNR_MODEL_COUNT], parts[7];
    unsigned stock = inventory(c,d,cars), count = parts_for(d,parts);
    if (delta) {
        unsigned n = page == RNR_PAGE_CARS ? stock : page == RNR_PAGE_GARAGE ? 3 :
                     page == RNR_PAGE_PARTS ? count+1 : rules->hero_count;
        unsigned next = next_choice(choice,n,delta);
        go(m,page,page == RNR_PAGE_HERO ? rnr_career_choice(rules,taken(c,index),next,delta) : next);
        return 1;
    }
    if (!(pressed & 0x8000)) return 0;
    if (page == RNR_PAGE_HERO) {
        if (taken(c,index) & rnr_hero_bit(choice)) return 0;
        d->hero = (int32_t)choice;
        go(m,RNR_PAGE_CARS,index);
    } else if (page == RNR_PAGE_GARAGE) {
        static const uint8_t pages[] = {RNR_PAGE_READY,RNR_PAGE_PARTS,RNR_PAGE_CARS};
        go(m,pages[choice],0);
        close_if_ready(c);
    } else {
        unsigned price, part = 0, model = 0;
        int buying_car = page == RNR_PAGE_CARS;
        if (buying_car) {
            model = cars[choice];
            if (d->model == (int32_t)model) {
                m->message = RNR_MSG_OWNED;
                return 1;
            }
            price = rules->prices[rnr_chassis(model)];
        } else {
            if (choice == count) {
                go(m,RNR_PAGE_GARAGE,0);
                return 1;
            }
            part = parts[choice];
            unsigned limit = part < 4 ? 3u : 6u;
#ifdef RNR_LIBRARY
            if (part >= 4) limit = rnr_dealer_capacity(index+2,d->model,part-4)-1;
#endif
            if (d->levels[part] >= limit) {
                m->message = RNR_MSG_FULL;
                return 1;
            }
            if (part < 4) price = rules->costs[part][d->levels[part]];
            else {
                unsigned type = equipment[rnr_chassis(d->model)][part-4];
#ifdef RNR_LIBRARY
                type = rnr_dealer_gear(index+2,d->model,part-4,type);
#endif
                if (nitro == part-3) type = 6;
                price = rules->charges[rnr_charge_price_id(type)];
            }
        }
        if (price > d->cash) {
            m->message = RNR_MSG_NEED;
            m->value = price - d->cash;
        } else if (!m->confirm) {
            m->confirm = 1;
            if (buying_car && d->model >= 0) m->message = RNR_MSG_REPLACE;
            else {
                m->message = RNR_MSG_CONFIRM;
                m->value = price;
            }
        } else {
            d->cash -= price;
            if (buying_car) {
                d->model = (int32_t)model;
                memset(d->levels, 0, sizeof(d->levels));
                go(m,RNR_PAGE_GARAGE,0);
            } else {
                ++d->levels[part];
                go(m,RNR_PAGE_PARTS,choice);
                m->message = RNR_MSG_INSTALLED;
                m->value = part;
            }
        }
    }
    return 1;
}

static uint8_t bcd(unsigned n) {
    return (uint8_t)((n % 10u) | ((n / 10u % 10u) << 4));
}

void rnr_career_credit(const RnrCareer *c, uint8_t *menus) {
    for (unsigned car = 2; car < c->native_count && car < 4; ++car) {
        uint8_t *bank = menus + 4 + (car-1)*26;
        const RnrCareerDriver *d = &c->drivers[car-2];
        unsigned cash = d->cash;
        for (unsigned i = 0; i < 4; ++i) {
            bank[19+i] = bcd(cash);
            cash /= 100;
        }
        bank[23] = (uint8_t)d->points;
        bank[24] = bcd(d->total);
        bank[25] = bcd(d->total / 100u);
    }
}

void rnr_career_finish_turn(RnrCareer *c, const uint8_t *menus, unsigned car) {
    if (car < 2 || car > 3) return;
    const uint8_t *bank = menus + 4 + (car-1)*26;
    RnrCareerDriver *d = &c->drivers[car-2];
    d->hero = bank[0];
    d->model = bank[2] == 8 ? -1 : bank[2];
    d->paint = bank[3];
    d->cash = 0;
    for (int i = 3; i >= 0; --i) {
        unsigned b = bank[19+i];
        d->cash = 100u * d->cash + 10u * (b >> 4) + (b & 15u);
    }
    for (unsigned i = 0; i < 4; ++i) d->levels[i] = bank[4+i];
    for (unsigned i = 0; i < 3; ++i) {
        unsigned type = rnr_equip_decode(i,bank[8+i]);
        unsigned charges = type < RNR_EQUIPMENT_COUNT ? bank[11+rnr_kit_index(bank+8,1,type,0)] : 0;
        d->levels[4+i] = charges ? charges-1 : 0;
    }
}
