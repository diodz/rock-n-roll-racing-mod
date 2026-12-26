#include "rnr_shop.h"
#include "rnr_career.h"
#include "rnr_driver_menu.h"
#include "rnr_inventory.h"
#include "rnr_fleet.h"
#include "rnr_flow.h"
#include "rnr_library.h"
#include "rnr_options.h"
#include "rnr_paint.h"
#include "rnr_race_host.h"
#include "rnr_podium.h"
#include "rnr_roster.h"
#include "rnr_session.h"
#include <emscripten/emscripten.h>
#include <string.h>

enum { OPEN=1, SOLD, LEAVING, TO_OPTIONS, OPTIONS, FROM_OPTIONS };
enum { LEFT=512, RIGHT=256, UP=2048, DOWN=1024, CONFIRM=0xd0c0 };
enum { QUIET=1, MOVE, ACCEPT, DENY, PAINT, GRIP=7, LOWER=8 };
enum { MOTOR=0x2ca, MOVING=0x2cc, SOUND_PHASE=0x1a60 };
static RnrShop menu;
static int enabled;

EMSCRIPTEN_KEEPALIVE int rnr_native_shop(int value) {
    /* Old input journals keep their original timing up to the cutoff.
       A shop already in progress keeps its current owner until it exits. */
    return enabled = value && rnr_race_slots();
}
EMSCRIPTEN_KEEPALIVE int rnr_shop_active(void) { return menu.state == OPEN; }
const RnrShop *rnr_shop(void) { return menu.state ? &menu : NULL; }
void rnr_shop_reset(void) { memset(&menu,0,sizeof menu); }
void rnr_shop_restore(const RnrShop *saved) {
    if (saved) menu = *saved;
    else rnr_shop_reset();
}
void rnr_shop_latch(const uint16_t held[4]) {
    if (rnr_shop_active() || menu.state >= TO_OPTIONS) menu.held &= held[menu.player];
}

static unsigned player(const uint8_t *r, const RnrMenus *u) {
    return u->turn ? u->turn : r[0xbff] == 1 && r[0x33b] ? 1 : r[0x33c];
}

static int career(const uint8_t *r) {
    return (r[0x356] == 4 || r[0x356] == 6) && r[0x33c] < 2 &&
           r[0x299] < RNR_PLANETS && rnr_roster_career(r);
}

static int shopping(const uint8_t *r) {
    unsigned mode = r[0x355];
    return (mode == SHOP_DEALER || mode == SHOP_PARTS || mode == SHOP_GARAGE) && career(r);
}

static unsigned dollars(const uint8_t *p) {
    unsigned cash = 0;
    for (int i=3; i>=0; --i) cash = 100*cash + 10*(p[i]>>4) + (p[i]&15);
    return cash;
}

static void pay(uint8_t *r, unsigned price) {
    menu.cash -= price;
    unsigned cash = menu.cash;
    for (unsigned i=0; i<4; ++i, cash/=100) r[0x13bb+i] = ((cash/10%10)<<4) | (cash%10);
    memcpy(r+0xe06+4*r[0x33c],r+0x13bb,4);
}

/* Equipment labels are ordered differently from both the editor's price
   rows and the profile's inventory. Use one mapping for all three views. */
static const uint8_t gear_id[] = {5,4,3,1,2,0,7,6,RNR_MINIGUN,RNR_DYNAMITE,RNR_GRAPPLE,RNR_INFERNO};
static const uint8_t part_id[] = {0,2,1,3};

unsigned rnr_shop_item(const uint8_t *store, unsigned player, unsigned model, unsigned slot) {
    unsigned stock = rnr_equip_decode(slot,RNR_BUS_DATA(store,0x21b1+5*slot+rnr_chassis(model)));
    return rnr_dealer_gear(player,model,slot,stock);
}

/* Both the profile's item IDs and the shop's text indices use the
   original slot encoding. Convert to absolute IDs before either lookup. */
void rnr_shop_labels(uint8_t *r, unsigned player) {
    for (unsigned i=0; i<3; ++i) {
        unsigned type = rnr_equip_decode(i,r[0xe33+4*i+player]);
        r[0x2bd+i] = rnr_equip_encode(i,rnr_equip_label(type));
    }
}

int rnr_shop_kit_valid(const uint8_t *codes, unsigned stride) {
    uint8_t ids[3];
    for (unsigned i=0; i<3; ++i) ids[i] = rnr_equip_decode(i,codes[i*stride]);
    return rnr_equip_valid(ids);
}

void rnr_shop_inventory(JSV10_2Machine *m) {
    uint8_t *r = m->wram;
    unsigned slot = r[0x33c];
    for (unsigned i=0; i<4; ++i) r[0x2e1+i] = r[0xdf6+4*part_id[i]+slot];
    for (unsigned i=0; i<8; ++i) r[0x2b5+i] = r[0xe6f+4*gear_id[i]+slot];
    rnr_shop_labels(r,slot);
}

unsigned rnr_gear_label(const uint8_t *r, unsigned kind) {
    return rnr_equip_decode(kind-4,r[0x2bd+kind-4]);
}

unsigned rnr_part_index(const uint8_t *store, unsigned model, unsigned cursor) {
    return RNR_BUS_DATA(store,0x9a72+model) + cursor;
}

unsigned rnr_part_kind(const uint8_t *store, unsigned index) {
    return RNR_BUS_DATA(store,0x9b5c+index);
}

unsigned rnr_part_level(const uint8_t *r, unsigned kind) {
    return kind < 4 ? r[0x2e1+kind] : r[0x2b5+rnr_shop_index(r,rnr_gear_label(r,kind))];
}

/* Keep the stock sprite and the three-level profile intact. The two
   additional tiers are sold at the same engine and tire sockets. */
unsigned rnr_upgrade_level(const uint8_t *r, unsigned player, unsigned kind) {
    unsigned level = rnr_part_level(r,kind);
    if (level == 3 && r[0xdf5] >= 2) level += rnr_advanced_level(r,player,kind);
    return level;
}

unsigned rnr_part_limit(const uint8_t *r, unsigned player, unsigned kind) {
    /* Equipment tiers include the charge supplied with a new chassis. */
    if ((kind == 0 || kind == 2) && r[0xdf5] >= 2 && rnr_wheel_skills_active(r))
        return r[0x299] >= 3 ? 5 : r[0x299] == 2 ? 4 : 3;
    return kind < 4 ? 3 : rnr_dealer_capacity(player,r[0xdf5],kind-4);
}

unsigned rnr_part_price(const uint8_t *r, unsigned player, unsigned kind) {
    const RnrCareerRules *rules = rnr_session_rules();
    if (kind >= 4) {
        unsigned label = rnr_gear_label(r,kind);
        return rules->charges[rnr_charge_price_id(gear_id[label])];
    }
    unsigned level = rnr_upgrade_level(r,player,kind);
    if (level < 3) return rules->costs[part_id[kind]][level];
    if (level >= rnr_part_limit(r,player,kind)) return 0;
    return (kind == 0 ? 75000u : 50000u) + (level-3)*25000u;
}

void rnr_claw_init(uint8_t *r) {
    r[RNR_CLAW_X] = rnr_claw_rail[r[0x2c8]];
    r[MOVING] = r[MOTOR] = 0;
    r[RNR_CAR_ROTATION] = 23;
}

int rnr_claw_valid(const uint8_t *r, unsigned animation, int delivered) {
    unsigned x = r[RNR_CLAW_X];
    if (r[0x2c8] > 2 || r[RNR_CAR_ROTATION] >= 24 || r[MOVING] > 1 ||
        r[MOTOR] > 2 || x < rnr_claw_rail[0] || (x & 1)) return 0;
    if (!animation) return !delivered && x <= rnr_claw_rail[2];
    unsigned target = rnr_claw_rail[r[0x2c8]];
    if (animation > RNR_CLAW_DELIVERY) target += 2*(animation-RNR_CLAW_DELIVERY);
    return x == target && x <= RNR_CLAW_EXIT && delivered == (x == RNR_CLAW_EXIT);
}

/* $81:91B4 and $92:E46A move toward the previous tick's selection before
   reading the pad. A second tap changes the destination, never the position.
   A paid car waits for alignment and the turntable before the hook drops. */
int rnr_claw_step(uint8_t *r, unsigned ticks, uint8_t *animation) {
    unsigned x = r[RNR_CLAW_X], target = rnr_claw_rail[r[0x2c8]];
    unsigned phase = r[RNR_CAR_ROTATION];
    if (!(ticks & 3) && (!animation || phase < 23)) r[RNR_CAR_ROTATION] = (phase+1)%24;
    if (animation && *animation >= RNR_CLAW_DELIVERY) {
        ++*animation;
        r[RNR_CLAW_X] += 2;
        return r[RNR_CLAW_X] == RNR_CLAW_EXIT ? 0 : QUIET;
    }
    r[MOVING] = x != target;
    if (r[MOVING]) r[RNR_CLAW_X] += x < target ? 2 : -2;
    else if (animation && phase >= 15) {
        if (++*animation == 36) return GRIP;
        if (*animation == RNR_CLAW_DELIVERY) r[MOVING] = 1;
    }
    return QUIET;
}

/* Effect 27 starts two looping voices. The original $3F cue sets flag
   13 for both. Do not lose a stop to a click, a busy port or an early exit.
   Give the score two ticks to initialize the loop before setting its flag. */
int rnr_dealer_tick(JSV10_2Machine *m, int action) {
    uint8_t *r = m->wram;
    if (r[0x35f] < 15) r[MOVING] = 0;
    if (r[MOTOR] == 1) r[MOTOR] = 2;
    else if (!!r[MOTOR] != r[MOVING]) {
        uint8_t phase = r[SOUND_PHASE];
        int ok = r[MOVING] ? rnr_menu_tick(m,27) : rnr_menu_command(m,13,11);
        if (phase != r[SOUND_PHASE]) r[MOTOR] = r[MOVING];
        return ok;
    }
    return rnr_menu_tick(m,action-QUIET);
}

int rnr_shop_valid(const RnrShop *v, const uint8_t *r, const RnrMenus *u, unsigned count) {
    static const uint8_t choices[] = {7,6,8,8,8,8};
    if (!v || !career(r) || v->mode != r[0x355] || v->state < OPEN || v->state > FROM_OPTIONS ||
        v->player > 3 || v->player != player(r,u) || v->rival >= count ||
        v->cash > 99999999 || v->cash != dollars(r+0x13bb) ||
        (v->state < LEAVING && (r[0x35f] != 15 || v->cursor != r[0x13b8])) ||
        v->slot > 2 || v->paint > 9 || v->timer > 90 ||
        v->message > RNR_SHOP_SUCCESS || (v->state == SOLD && v->message != RNR_SHOP_SUCCESS) ||
        (v->message == RNR_SHOP_SUCCESS && (v->mode != SHOP_DEALER || v->state == OPEN))) return 0;
    if (v->state >= TO_OPTIONS) {
        if (!rnr_flow_active(r) || v->message || v->timer || v->animation || v->slot ||
            v->paint || v->cursor != r[0x13b8]) return 0;
        if (v->state == OPTIONS)
            return v->mode == SHOP_OPTIONS && rnr_options_valid(r,v->player);
        if (v->mode != SHOP_GARAGE || v->cursor != 4 || r[0x35f] >= 15) return 0;
    } else if (!shopping(r)) return 0;
    if (v->mode == SHOP_DEALER) {
        if (!rnr_claw_valid(r,v->animation,v->state == LEAVING && v->message == RNR_SHOP_SUCCESS)) return 0;
        if (v->message == RNR_SHOP_SUCCESS) {
            if (v->cursor != 1 || v->timer || v->paint != r[0x2a2+r[0x33c]] ||
                r[0xdf2+v->slot] != r[0x2a0+r[0x33c]]) return 0;
        } else if (v->animation) return 0;
        unsigned model = r[0xdf2+v->slot];
        return v->slot == r[0x2c8] && v->paint == r[0xe2d] &&
               rnr_model_valid(r[0xdf2]) && rnr_model_valid(r[0xdf3]) && rnr_model_valid(r[0xdf4]) &&
               v->cursor < 2+rnr_paint_count(model) && rnr_paint_available(model,v->paint);
    }
    if (v->state == SOLD || v->animation || !rnr_shop_kit_valid(r+0x2bd,1)) return 0;
    if (v->mode == SHOP_GARAGE)
        return v->cursor < 5 && r[0x29c+r[0x33c]] < count && rnr_model_valid(r[0x2a0+r[0x33c]]) &&
               r[0x2a2+r[0x33c]] <= 9 && rnr_model_valid(r[0xdf4]) && r[0xe2f] <= 9;
    if (!rnr_model_valid(r[0xdf5]) || r[0xe30] > 9 || v->cursor >= choices[r[0xdf5]]) return 0;
    for (unsigned i=0; i<7; ++i) {
        if ((i < 4 && rnr_part_level(r,i) > 3) || rnr_upgrade_level(r,v->player,i) > rnr_part_limit(r,v->player,i)) return 0;
    }
    return 1;
}

int rnr_shop_entering(const uint8_t *r) {
    /* Post-race visits keep the podium phase through the next grid.
       Older journals used the compatibility shop on these visits. */
    return enabled && !menu.state && r[0x35f] == 14 && shopping(r) &&
           (r[0x356] == 4 || rnr_results_enabled());
}

void rnr_shop_transition(JSV10_2Machine *m, const RnrMods *mods,
                         int entering, uint16_t a, uint16_t b) {
    const uint8_t *r = m->wram;
    if (menu.state == LEAVING && (!shopping(r) || r[0x355] != menu.mode)) rnr_shop_reset();
    if (!entering || r[0x35f] != 15 || !shopping(r)) return;
    unsigned seat = player(r,&mods->menus), mode = r[0x355];
    RnrShop next = {.mode=mode,.player=seat,.state=OPEN,.held=seat ? b : a,
                    .cash=dollars(r+0x13bb),.cursor=r[0x13b8]};
    if (mode == SHOP_DEALER) {
        next.slot = r[0x2c8];
        if (next.slot > 2) return;
        rnr_claw_init(m->wram);
        rnr_shop_preview(m->wram,&mods->menus);
        next.paint = r[0xe2d];
    } else if (mode == SHOP_GARAGE) {
        next.rival = rnr_roster_rival(mods,r,RNR_HEROES+r[0x299]);
    }
    if (rnr_shop_valid(&next,r,&mods->menus,rnr_roster_size(mods))) menu = next;
}

RnrShopView rnr_dealer_view(const uint8_t *r) {
    RnrShopView view = {.player=menu.player,.slot=menu.slot,.cursor=menu.cursor,.planet=r[0x299],
                        .claw_x=r[RNR_CLAW_X],.rotation=r[RNR_CAR_ROTATION],
                        .brightness=r[0x35f]&15,.frame=menu.ticks,.cash=menu.cash,
                        .text_id=menu.message,.animation=menu.animation,.banner=r[0x2d0]==2};
    memcpy(view.models,r+0xdf2,3);
    memset(view.paints,menu.paint,3);
    view.cost = rnr_session_rules()->prices[rnr_chassis(view.models[view.slot])];
    return view;
}

static int reject(unsigned message) {
    menu.message = message;
    menu.timer = 90;
    return DENY;
}

static int reserved(const uint8_t *r, const RnrMenus *u, unsigned paint) {
    if (r[0xbff] == 1) return 0;
    if (paint == r[0x2a2+(r[0x33c]^1)]) return 1;
    if (!u) return 0;
    for (unsigned i=1; i<u->count && i<4; ++i)
        if (i != player(r,u) && rnr_model_valid(u->bank[i-1][2]) && u->bank[i-1][3] == paint) return 1;
    return 0;
}

/* A different chassis can have a different set of paints. There are
   always at least five offers, so the other three seats cannot block all. */
void rnr_shop_preview(uint8_t *r, const RnrMenus *u) {
    unsigned model = r[0xdf2+r[0x2c8]];
    if (rnr_paint_available(model,r[0xe2d]) &&
        (rnr_model_paints(model) == RNR_STOCK_PAINTS || !reserved(r,u,r[0xe2d]))) return;
    for (unsigned i=0; i<rnr_paint_count(model); ++i) {
        unsigned paint = rnr_paint_at(model,i);
        if (!reserved(r,u,paint)) {
            memset(r+0xe2d,paint,3);
            return;
        }
    }
}

/* Keep the recorded three-slot window for purchases and replays.
   rnr_shop_layout expands it to four fixed bays for the display. */
int rnr_dealer_move(uint8_t *r, const uint8_t *store, int left) {
    unsigned slot = r[0x2c8];
    if (left ? slot > 0 : slot < 2) {
        r[0x2c8] = left ? slot-1 : slot+1;
    } else if (!rnr_model_valid(RNR_HATCH)) {
        return 0;
    } else if (!left && r[0xdf4] != RNR_HATCH) {
        r[0xdf2] = r[0xdf3];
        r[0xdf3] = r[0xdf4];
        r[0xdf4] = RNR_HATCH;
    } else if (left && r[0xdf4] == RNR_HATCH) {
        for (unsigned i=0; i<3; ++i)
            r[0xdf2+i] = RNR_BUS_DATA(store,0x929c+6*i+r[0x299]);
    } else return 0;
    return 1;
}

static int dealer(JSV10_2Machine *m, const RnrMods *mods, unsigned edge) {
    uint8_t *r = m->wram;
    unsigned slot = r[0x33c];
    unsigned model = r[0xdf2+menu.slot];
    if (edge & CONFIRM) {
        if (!menu.cursor) return r[0x298] ? reject(RNR_SHOP_NO_WHEELS) : 0;
        if (menu.cursor > 1) {
            unsigned paint = rnr_paint_at(model,menu.cursor-2);
            if (reserved(r,&mods->menus,paint)) return reject(RNR_SHOP_PAINT_TAKEN);
            memset(r+0xe2d,paint,3);
            menu.paint = paint;
            return PAINT;
        }
        if (rnr_model_paints(model) != RNR_STOCK_PAINTS && reserved(r,&mods->menus,menu.paint))
            return reject(RNR_SHOP_PAINT_TAKEN);
        if (model == r[0x2a0+slot] && menu.paint == r[0x2a2+slot])
            return reject(RNR_SHOP_OWNED);
        unsigned price = rnr_session_rules()->prices[rnr_chassis(model)];
        if (price > menu.cash) return reject(RNR_SHOP_NO_MONEY);
        /* Install once, before the first frame of the sale. Only an EXIT
           is sent to the transition code, never another BUY. */
        pay(r,price);
        rnr_trade_in(r,menu.player);
        r[0x2a0+slot] = r[0xdf5] = model;
        r[0x2a2+slot] = r[0xe30] = menu.paint;
        for (unsigned i=0; i<4; ++i) r[0xdf6+4*i+slot] = 0;
        for (unsigned i=0; i<8; ++i) r[0xe6f+4*i+slot] = r[0x2b5+i] = 1;
        for (unsigned i=0; i<3; ++i) {
            unsigned type = rnr_shop_item(m->rom,menu.player,model,i);
            r[0xe33+4*i+slot] = rnr_equip_encode(i,type);
        }
        rnr_shop_labels(r,slot);
        menu.state = SOLD;
        menu.message = RNR_SHOP_SUCCESS;
        return LOWER;
    }
    if (edge & (UP|DOWN)) {
        unsigned count = 2 + rnr_paint_count(model);
        menu.cursor = (menu.cursor + (edge & UP ? count-1 : 1)) % count;
        return MOVE;
    }
    if ((edge & (LEFT|RIGHT)) && rnr_dealer_move(r,m->rom,edge & LEFT)) {
        menu.slot = r[0x2c8];
        rnr_shop_preview(r,&mods->menus);
        menu.paint = r[0xe2d];
        if (menu.cursor >= 2 + rnr_paint_count(r[0xdf2+menu.slot])) menu.cursor = 1;
    }
    return QUIET;
}

static int parts(JSV10_2Machine *m, unsigned edge) {
    uint8_t *r = m->wram;
    unsigned index = rnr_part_index(m->rom,rnr_chassis(r[0xdf5]),menu.cursor);
    if (!(edge & CONFIRM)) {
        /* Some chassis have no tires or shocks. The layout supplies four
           directional neighbours for each visible socket, including EXIT. */
        unsigned base = edge & UP ? 0x9ac8 : edge & DOWN ? 0x9aed : edge & LEFT ? 0x9b12 : 0x9b37;
        unsigned next = RNR_BUS_DATA(m->rom,base+index);
        if (next == 255) return QUIET;
        menu.cursor = next;
        return MOVE;
    }
    if (!menu.cursor) return 0;
    unsigned kind = rnr_part_kind(m->rom,index);
    if (kind > 6) return QUIET;
    unsigned level = rnr_upgrade_level(r,menu.player,kind), slot = r[0x33c];
    if (level >= rnr_part_limit(r,menu.player,kind)) return reject(RNR_SHOP_OWNED);
    unsigned price = rnr_part_price(r,menu.player,kind);
    if (price > menu.cash) return reject(RNR_SHOP_NO_MONEY);
    pay(r,price);
    if (kind < 4 && level >= 3) {
        rnr_advanced_buy(r,menu.player,kind);
    } else if (kind < 4) {
        r[0xdf6+4*part_id[kind]+slot] = ++r[0x2e1+kind];
    } else {
        unsigned t = rnr_shop_index(r,rnr_gear_label(r,kind));
        r[0xe6f+4*gear_id[t]+slot] = ++r[0x2b5+t];
    }
    return ACCEPT;
}

static int navigate(JSV10_2Machine *m, const RnrMods *mods, unsigned edge) {
    if (menu.mode == SHOP_DEALER) {
        int action = rnr_claw_step(m->wram,menu.ticks+1,menu.state == SOLD ? &menu.animation : NULL);
        if (menu.state == SOLD) return action;
    }
    if (menu.timer && !--menu.timer) menu.message = RNR_SHOP_NORMAL;
    if (!(edge & (CONFIRM|UP|DOWN|LEFT|RIGHT))) return QUIET;
    menu.message = RNR_SHOP_NORMAL;
    menu.timer = 0;
    if (menu.mode == SHOP_DEALER) return dealer(m,mods,edge);
    if (menu.mode == SHOP_PARTS) return parts(m,edge);
    if (edge & CONFIRM) return 0;
    if (!(edge & (LEFT|RIGHT))) return QUIET;
    menu.cursor = (menu.cursor + (edge & LEFT ? 4 : 1)) % 5;
    return MOVE;
}

int rnr_shop_input(JSV10_2Machine *m, const RnrMods *mods, uint16_t *a, uint16_t *b) {
    if (!menu.state) return 0;
    if (menu.state == LEAVING) { *a = *b = 0; return 0; }
    uint16_t pad = menu.player ? *b : *a;
    unsigned edge = pad & ~menu.held;
    menu.held = pad;
    uint8_t *r = m->wram;
    /* Keep the garage's cash, rival and sprite positions in place. The
       options screen has no purchases and never advances the turn. */
    if (menu.state == OPTIONS) {
        int next = rnr_options_input(m,mods,pad);
        if (next >= 0) {
            menu.cursor = r[0x13b8];
            return next;
        }
        menu.mode = r[0x355] = SHOP_GARAGE;
        menu.cursor = r[0x13b8] = 4;
        menu.state = FROM_OPTIONS;
        return QUIET;
    }
    if (menu.state == FROM_OPTIONS) {
        if (++r[0x35f] == 15) menu.state = OPEN;
        return QUIET;
    }
    if (menu.state == TO_OPTIONS) {
        if (r[0x35f]) --r[0x35f];
        else {
            rnr_options_start(m,mods,menu.player,pad);
            menu.state = OPTIONS;
            menu.mode = SHOP_OPTIONS;
            menu.cursor = r[0x13b8];
        }
        return QUIET;
    }
    if (menu.mode == SHOP_GARAGE && menu.cursor == 4 && (edge & CONFIRM) && rnr_flow_active(r)) {
        menu.state = TO_OPTIONS;
        --r[0x35f];
        return ACCEPT;
    }
    int action = navigate(m,mods,edge);
    r[0x13b8] = menu.cursor;
    if (action) return action;
    if (menu.state == SOLD) {
        r[0x298] = 0; /* Wheels installed, release the mandatory first visit. */
        r[0x13b8] = 0;
    }
    memset(r+0x33d,0,4);
    *a = menu.player ? 0 : 0x8000;
    *b = menu.player ? 0x8000 : 0;
    menu.state = LEAVING;
    return 0;
}

int rnr_shop_advance(JSV10_2Machine *m, int action) {
    ++menu.ticks;
    if (menu.state == OPTIONS) return rnr_options_advance(m,action);
    if (menu.mode == SHOP_DEALER) return rnr_dealer_tick(m,action);
    return rnr_menu_tick(m,action-QUIET);
}
