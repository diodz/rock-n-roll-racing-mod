#include "rnr_versus.h"
#include "rnr_career.h"
#include "rnr_driver_menu.h"
#include "rnr_inventory.h"
#include "rnr_flow.h"
#include "rnr_fleet.h"
#include "rnr_sprite12.h"
#include "rnr_options.h"
#include "rnr_paint.h"
#include "rnr_podium.h"
#include "rnr_resource.h"
#include "rnr_results_art.h"
#include "rnr_roster.h"
#include "rnr_session.h"
#include <stddef.h>
#include <string.h>

enum { LEFT=0x200, RIGHT=0x100, UP=0x800, DOWN=0x400, SELECT=0x2000, CONFIRM=0xd0c0 };
enum { QUIET=1, MOVE, ACCEPT, DENY, PAINT, LOWER=8 };
enum { HERO=1, DEALER, HUB, PARTS, PLANET, OPTIONS, RESULTS, GRID, TITLE };
enum { CURSOR=0x13b8, LIGHT=0x35f, PORT=0x33c, HUMANS=0xbff, SPRITES=0x13fa, READY=0x241 };
static const uint8_t modes[] = {0,24,6,10,4,24,22,18};

int rnr_versus_active(const uint8_t *r) {
    return r && r[0x31c] == 1 && r[RNR_VS_OFFSET] && rnr_flow_active(r);
}

int rnr_versus_valid(const uint8_t *r, unsigned count) {
    RnrVersus v;
    if (!rnr_versus_active(r)) return 0;
    memcpy(&v,r+RNR_VS_OFFSET,sizeof v);
    if (v.page < HERO || v.page > RESULTS || modes[v.page] != r[0x355] ||
        v.next > TITLE || v.player >= r[HUMANS] || r[HUMANS] > 2 ||
        r[HUMANS] > rnr_session_player_limit() || r[PORT] >= r[HUMANS] ||
        v.reserved || v.focus >= r[HUMANS] || v.slide > 31 || v.mandatory > 1 ||
        v.message > RNR_SHOP_SUCCESS || v.timer > 90 || v.prompt > 2 ||
        v.voice.enabled > 1 || v.voice.phase >= 4096 || v.voice.duck > 1024 ||
        r[0x255] || r[0x31b] || r[0x33b] || r[0xf0e] || r[0x336] >= 3 ||
        r[0x299] >= RNR_PLANETS || r[LIGHT] > 15 || r[0x31e] > 31 ||
        r[0x2d4] != (v.page == PLANET) || r[0x2d5] ||
        r[READY] > 1 || r[READY+1] > 1 ||
        (v.next && r[LIGHT] == 15) || (v.page != HUB && v.prompt) ||
        (v.page != HUB && v.player != r[PORT]) ||
        (v.page > DEALER && v.mandatory) || (v.page == HERO && !v.mandatory) ||
        (v.page != DEALER && (v.animation || v.timer || v.message))) return 0;
    for (unsigned i=0; i<r[HUMANS]; ++i) {
        unsigned model = r[0x2a0+i];
        int waiting = v.page == HERO || (v.mandatory &&
            (i > v.player || (i == v.player && v.message != RNR_SHOP_SUCCESS)));
        if (r[0x29c+i] >= count || (waiting ? model != 8 || r[0x2a2+i] > 5 :
            !rnr_model_valid(model) || !rnr_paint_available(model,r[0x2a2+i])) ||
            (!waiting && !rnr_shop_kit_valid(r+0xe33+i,4))) return 0;
        for (unsigned j=0; j<2; ++j) {
            unsigned pair = r[0x2ac+2*i+j];
            if (pair > 0x99 || (pair&15) > 9) return 0;
        }
    }
    if (r[HUMANS] == 2 && v.page != HERO &&
        (r[0x29c] == r[0x29d] || r[0x2a2] == r[0x2a3])) return 0;
    switch (v.page) {
    case HERO:
        return (!v.next || v.next == (v.player+1 < r[HUMANS] ? HERO : DEALER)) &&
               r[CURSOR] < count && !(rnr_session_rules()->hidden & rnr_hero_bit(r[CURSOR])) &&
               (!v.player || r[CURSOR] != r[0x29c]);
    case PLANET: return (!v.next || v.next == HUB) && r[CURSOR] < RNR_PLANETS;
    case DEALER:
        if (!rnr_claw_valid(r,v.animation,v.next && v.message == RNR_SHOP_SUCCESS) ||
            !rnr_model_valid(r[0xdf2]) || !rnr_model_valid(r[0xdf3]) || !rnr_model_valid(r[0xdf4]) ||
            r[CURSOR] >= 2+rnr_paint_count(r[0xdf2+r[0x2c8]]) ||
            !rnr_paint_available(r[0xdf2+r[0x2c8]],r[0xe2d]) ||
            r[0xe2e] != r[0xe2d] || r[0xe2f] != r[0xe2d]) return 0;
        if (v.message == RNR_SHOP_SUCCESS)
            return r[CURSOR] == 1 && !v.timer && r[0xe2d] == r[0x2a2+v.player] &&
                   r[0xdf2+r[0x2c8]] == r[0x2a0+v.player] &&
                   (!v.next || v.next == (v.mandatory && v.player+1 < r[HUMANS] ? DEALER : HUB));
        return !v.animation && (!v.next || (!v.mandatory && v.next == HUB));
    case HUB:
        if (v.next && v.next != PARTS && v.next != PLANET && v.next != DEALER &&
            v.next != OPTIONS && v.next != GRID && v.next != TITLE) return 0;
        return !r[PORT] && v.opponent < count && rnr_model_valid(r[0xdf4]) && r[0xe2f] <= 9 &&
               r[CURSOR] < 5 && r[CURSOR+1] < 5 && r[CURSOR+2] < 5;
    case PARTS: {
        static const uint8_t choices[] = {7,6,8,8,8,8};
        if (v.next && v.next != HUB) return 0;
        if (!rnr_model_valid(r[0xdf5]) || r[0xe30] > 9 || r[CURSOR] >= choices[r[0xdf5]] ||
            !rnr_shop_kit_valid(r+0x2bd,1)) return 0;
        for (unsigned i=0; i<7; ++i)
            if (rnr_part_level(r,i) != rnr_part_limit(r,v.player,i)) return 0;
        return 1;
    }
    case OPTIONS: return !v.next && rnr_options_valid(r,v.player);
    case RESULTS:
        if ((v.next && v.next != HUB) || v.voice.next_award > 5) return 0;
        if (!rnr_career_podium(r) || v.ticks > 320) return 0;
        for (unsigned i=0; i<4; ++i)
            if ((unsigned)v.drivers[i] >= count) return 0;
        return 1;
    }
    return 0;
}

static void parts(uint8_t *r, unsigned player) {
    unsigned model = r[0x2a0+player];
    r[0xdf5] = model;
    r[0xe30] = r[0x2a2+player];
    rnr_shop_labels(r,player);
    memset(r+0x2e1,3,4);
    memset(r+0x2b5,7,8);
    for (unsigned i=0; i<3; ++i)
        r[0x2b5+rnr_shop_index(r,rnr_gear_label(r,4+i))] = rnr_dealer_capacity(player,model,i);
}

static void purchase(uint8_t *r, const uint8_t *store, unsigned player) {
    unsigned model = r[0xdf2+r[0x2c8]];
    r[0x2a0+player] = model;
    r[0x2a2+player] = r[0xe2d];
    for (unsigned i=0; i<3; ++i) {
        unsigned type = rnr_shop_item(store,player,model,i);
        r[0xe33+4*i+player] = rnr_equip_encode(i,type);
    }
    for (unsigned i=0; i<3; ++i) {
        unsigned type = rnr_equip_decode(i,r[0xe33+4*i+player]);
        r[0xe6f+4*rnr_stock_index(r,player,type)+player] = rnr_dealer_capacity(player,model,i);
    }
}

static void hub(uint8_t *r, RnrVersus *v, JSV10_2Machine *m, const RnrMods *mods) {
    /* The original shared hub has two independent cursors. The left
       portrait and car stay with P1 regardless of which pad just moved. */
    const uint8_t *store = m->rom;
    unsigned planet = r[0x299];
    int pair = r[HUMANS] == 2;
    v->opponent = pair ? r[0x29d] : rnr_roster_rival(mods,r,RNR_HEROES+planet);
    v->mandatory = v->player = r[PORT] = 0;
    r[0x2b0] = r[0x29c];
    r[0xdf4] = pair ? r[0x2a1] : RNR_BUS_DATA(store,0xb64e + planet);
    r[0xe2f] = pair ? r[0x2a3] : 8;
    parts(r,0);
    rnr_garage_layout(m,mods);
    memset(r+CURSOR+1,0,2);
}

static void enter(JSV10_2Machine *m, const RnrMods *mods, RnrVersus *v, unsigned page) {
    uint8_t *r = m->wram;
    v->page = page;
    v->next = v->ticks = v->timer = v->slide = v->prompt = v->animation = v->message = 0;
    r[0x355] = modes[page];
    r[0x356] = page == RESULTS || r[0x31e] ? 6 : 4;
    r[0x2d4] = page == PLANET;
    r[0x2d5] = r[0x2d0] = r[0x298] = r[CURSOR] = r[LIGHT] = 0;
    r[PORT] = v->player;
    memset(r+SPRITES,0,84);
    switch (page) {
    case HERO:
        r[0x2b0] = r[CURSOR] = rnr_career_choice(rnr_session_rules(),
                                v->player ? rnr_hero_bit(r[0x29c]) : 0,0,1);
        break;
    case DEALER:
        r[CURSOR] = v->mandatory;
        r[0x2c8] = v->mandatory ? 1+v->player : 0;
        rnr_claw_init(r);
        for (unsigned i=0; i<3; ++i) {
            r[0xdf2+i] = RNR_BUS_DATA(m->rom,0x929c+6*i+r[0x299]);
            r[0xe2d+i] = r[0x2a2+v->player];
        }
        rnr_shop_preview(r,NULL);
        break;
    case HUB: hub(r,v,m,mods); break;
    case PARTS: parts(r,v->player); break;
    case PLANET: r[CURSOR] = r[0x299]; break;
    case OPTIONS: rnr_options_start(m,mods,v->player,v->held[v->player]); break;
    case RESULTS:
        rnr_callouts_init(&v->voice,m,mods);
        for (unsigned i=0; i<4; ++i) {
            /* Match podium portraits to the voices chosen for this grid,
               including a displaced rival and custom family drivers. */
            v->drivers[i] = i < r[HUMANS] ? r[0x29c+i] : RNR_RIP+(i&1);
            if (i >= r[HUMANS])
                for (unsigned id=0; id<rnr_roster_size(mods); ++id)
                    if (rnr_voice(m,id) == r[0x20c+i]) { v->drivers[i] = id; break; }
        }
        break;
    }
}

static void project(JSV10_2Machine *m, const RnrVersus *v) {
    uint8_t *r = m->wram;
    uint8_t *sprites = r+SPRITES;
    switch (v->page) {
    case HUB: r[0x13bb] = v->prompt; break;
    case HERO: case PLANET: {
        int distance = v->slide & 15;
        int offset = distance*distance/2;
        int scroll = -56 + (v->slide & 16 ? offset : -offset);
        r[0x2c4] = (uint8_t)scroll;
        r[0x2c5] = (uint16_t)scroll>>8;
        sprites[4] = 15;
        sprites[5] = 118;
        sprites[7] = 0x32;
        break;
    }
    case DEALER: {
        RnrShopView view = rnr_versus_dealer(r,v);
        rnr_shop_sprites(&view,sprites);
        break;
    }
    case PARTS: rnr_parts_sprites(sprites,m->rom,r); break;
    case RESULTS: rnr_results_sprites(sprites,v->ticks); break;
    }
}

void rnr_versus_begin(JSV10_2Machine *m, const RnrMods *mods, int results) {
    uint8_t *r = m->wram;
    RnrVersus v = {0};
    r[READY] = r[READY+1] = r[0x328] = r[0x33b] = 0;
    if (!results) {
        r[0x299] = r[0x29b] = r[0x31e] = 0;
        r[0x29a] = 1;
        r[0x29c] = 0;
        r[0x29d] = 1;
        r[0x2a0] = r[0x2a1] = 8;
        r[0x2a2] = 4;
        r[0x2a3] = 0;
        memset(r+0x2a8,0,8);
        for (unsigned i=0; i<4; ++i) memset(r+0xdf6+4*i,3,2);
        for (unsigned i=0; i<8; ++i) memset(r+0xe6f+4*i,7,2);
        v.mandatory = 1;
    }
    enter(m,mods,&v,results ? RESULTS : HERO);
    project(m,&v);
    memcpy(r+RNR_VS_OFFSET,&v,sizeof v);
}

static int leave(uint8_t *r, RnrVersus *v, unsigned next) {
    v->next = next;
    --r[LIGHT];
    return ACCEPT;
}

static int choose(JSV10_2Machine *m, const RnrMods *mods, RnrVersus *v, unsigned edge) {
    uint8_t *r = m->wram;
    unsigned player = v->player;
    if (edge & CONFIRM) {
        if (v->page == PLANET) {
            r[0x299] = r[CURSOR];
            return leave(r,v,HUB);
        }
        r[0x29c+player] = r[CURSOR];
        r[0x212+player] = r[0x20c+player] = rnr_voice(m,r[CURSOR]);
        rnr_callouts_init(&v->voice,m,mods);
        v->voice.word = v->voice.name[player];
        return leave(r,v,player+1 < r[HUMANS] ? HERO : DEALER);
    }
    if (!(edge & (LEFT|RIGHT))) return QUIET;
    unsigned count = v->page == PLANET ? RNR_PLANETS : rnr_roster_size(mods);
    unsigned next = (r[CURSOR] + (edge & LEFT ? count-1 : 1)) % count;
    if (v->page == HERO) {
        next = rnr_career_choice(rnr_session_rules(),player ? rnr_hero_bit(r[0x29c]) : 0,
                                 next,edge & LEFT ? -1 : 1);
        if (next >= count || next == r[CURSOR]) return QUIET;
        r[0x2b0] = next;
    }
    r[CURSOR] = next;
    v->slide = (edge & LEFT ? 16 : 0) | 15;
    return MOVE;
}

static int dealer(JSV10_2Machine *m, RnrVersus *v, unsigned edge) {
    uint8_t *r = m->wram;
    int sold = v->message == RNR_SHOP_SUCCESS;
    int action = rnr_claw_step(r,v->ticks,sold ? &v->animation : NULL);
    if (sold) return action ? action : leave(r,v,v->mandatory && v->player+1 < r[HUMANS] ? DEALER : HUB);
    if (v->timer && !--v->timer) v->message = 0;
    if (!edge) return QUIET;
    v->message = v->timer = 0;
    unsigned cursor = r[CURSOR];
    unsigned model = r[0xdf2+r[0x2c8]];
    if (edge & CONFIRM) {
        if (!cursor) {
            if (!v->mandatory) return leave(r,v,HUB);
            v->message = RNR_SHOP_NO_WHEELS;
            v->timer = 90;
            return DENY;
        }
        if (cursor > 1) {
            unsigned paint = rnr_paint_at(model,cursor-2);
            if (r[HUMANS] == 2 && r[0x2a2+(v->player^1)] == paint) {
                v->message = RNR_SHOP_PAINT_TAKEN;
                v->timer = 90;
                return DENY;
            }
            memset(r+0xe2d,paint,3);
            return PAINT;
        }
        purchase(r,m->rom,v->player);
        v->message = RNR_SHOP_SUCCESS;
        return LOWER;
    }
    if (edge & (UP|DOWN)) {
        unsigned count = 2 + rnr_paint_count(model);
        r[CURSOR] = (cursor + (edge & UP ? count-1 : 1)) % count;
        return MOVE;
    }
    if ((edge & (LEFT|RIGHT)) && rnr_dealer_move(r,m->rom,edge & LEFT)) {
        rnr_shop_preview(r,NULL);
        if (cursor >= 2+rnr_paint_count(r[0xdf2+r[0x2c8]])) r[CURSOR] = 1;
    }
    return QUIET;
}

static int equipment(JSV10_2Machine *m, RnrVersus *v, unsigned edge) {
    uint8_t *r = m->wram;
    if (edge & CONFIRM) return r[CURSOR] ? DENY : leave(r,v,HUB);
    if (!(edge & (UP|DOWN|LEFT|RIGHT))) return QUIET;
    unsigned base = edge & UP ? 0x9ac8 : edge & DOWN ? 0x9aed : edge & LEFT ? 0x9b12 : 0x9b37;
    unsigned index = rnr_part_index(m->rom,rnr_chassis(r[0xdf5]),r[CURSOR]);
    unsigned next = RNR_BUS_DATA(m->rom,base+index);
    if (next == 255) return QUIET;
    r[CURSOR] = next;
    return MOVE;
}

static int garage(uint8_t *r, RnrVersus *v, const uint16_t edge[2]) {
    if (v->prompt) {
        unsigned pressed = edge[v->focus];
        if (pressed & SELECT) v->prompt = 0;
        else if (pressed & (LEFT|RIGHT)) v->prompt = 3-v->prompt;
        else if (pressed & CONFIRM) {
            if (v->prompt == 2) return leave(r,v,TITLE);
            v->prompt = 0;
        } else return QUIET;
        return MOVE;
    }
    int sound = QUIET;
    for (unsigned i=0; i<r[HUMANS]; ++i) {
        unsigned pressed = edge[i];
        if (pressed & SELECT) {
            v->focus = i;
            v->prompt = 1;
            return MOVE;
        }
        if (!(pressed & (LEFT|RIGHT|CONFIRM))) continue;
        v->focus = i;
        if (pressed & (LEFT|RIGHT)) {
            r[READY+i] = 0;
            r[CURSOR+1+i] = (r[CURSOR+1+i]+(pressed & LEFT ? 4 : 1))%5;
            r[CURSOR] = r[CURSOR+1+i];
            v->ticks = 0;
            sound = MOVE;
            continue;
        }
        unsigned choice = r[CURSOR] = r[CURSOR+1+i];
        if (choice) {
            static const uint8_t page[] = {GRID,PARTS,PLANET,DEALER,OPTIONS};
            v->player = i;
            r[READY] = r[READY+1] = 0;
            return leave(r,v,page[choice]);
        }
        if (!r[READY+i]) sound = ACCEPT;
        r[READY+i] = 1;
    }
    if (r[READY] && (r[HUMANS] == 1 || r[READY+1])) return leave(r,v,GRID);
    return sound;
}

static void score(uint8_t *r) {
    /* Two packed decimal pairs per score, in hundreds of points. No
       career wallets, qualification or division changes in Versus. */
    static const unsigned points[] = {4,2,1,0};
    for (unsigned i=0; i<r[HUMANS]; ++i) {
        unsigned carry = points[r[0xc39+i]];
        for (unsigned j=0; j<2; ++j) {
            uint8_t *p = r+0x2ac+2*i+j;
            carry += (*p&15)+10u*(*p>>4);
            *p = (uint8_t)((carry/10%10)<<4 | (carry%10));
            carry /= 100;
        }
    }
}

static int podium(uint8_t *r, RnrVersus *v, unsigned edge) {
    if (edge & CONFIRM) {
        score(r);
        v->ticks = 320;
        return leave(r,v,HUB);
    }
    if (v->ticks > 320) v->ticks = 320;
    rnr_callouts_awards(&v->voice,r+0xc39,v->ticks,0);
    for (unsigned rank=0; rank<3; ++rank) {
        if (v->ticks == rnr_podium_start(rank)) {
            return 1+4;
        }
        if (v->ticks == rnr_podium_start(rank)+33+(rank != 0)) return 1+11;
    }
    return QUIET;
}

static int navigate(JSV10_2Machine *m, const RnrMods *mods, RnrVersus *v, const uint16_t edge[2]) {
    uint8_t *r = m->wram;
    if (v->page == OPTIONS) {
        int action = rnr_options_input(m,mods,v->held[v->player]);
        if (action != -1) return action;
        enter(m,mods,v,HUB);
        return QUIET;
    }
    if (v->next) {
        if (r[LIGHT]) { --r[LIGHT]; return QUIET; }
        if (v->next == GRID || v->next == TITLE) {
            r[0x355] = r[READY] = r[READY+1] = r[PORT] = 0;
            if (v->next == TITLE) return RNR_VS_TITLE;
            /* The original Versus circuit rotates 1..31, independently of
               the garage planet. #32..36 remain in the career schedule. */
            r[0x31e] = r[0x13bf] = r[0x31e]%31+1;
            for (unsigned i=0; i<r[HUMANS]; ++i) {
                r[0xdf2+i] = r[0x2a0+i];
                r[0xe2d+i] = r[0x2a2+i];
                r[0x20c+i] = r[0x212+i];
            }
            return RNR_VS_GRID;
        }
        if (v->page == HERO) v->player = v->next == HERO;
        if (v->page == DEALER && v->next == DEALER) v->player = 1;
        enter(m,mods,v,v->next);
        return QUIET;
    }
    if (r[LIGHT] < 15) { ++r[LIGHT]; return QUIET; }
    ++v->ticks;
    if (v->slide && !(--v->slide & 15)) v->slide = 0;
    switch (v->page) {
    case HERO: case PLANET: return choose(m,mods,v,edge[v->player]);
    case DEALER: return dealer(m,v,edge[v->player]);
    case PARTS: return equipment(m,v,edge[v->player]);
    case HUB: return garage(r,v,edge);
    case RESULTS: return podium(r,v,edge[0] | (r[HUMANS]==2 ? edge[1] : 0));
    default: return 0;
    }
}

int rnr_versus_input(JSV10_2Machine *m, const RnrMods *mods, uint16_t a, uint16_t b) {
    RnrVersus v;
    uint8_t *r = m->wram;
    memcpy(&v,r+RNR_VS_OFFSET,sizeof v);
    uint16_t edge[] = {a & ~v.held[0],b & ~v.held[1]};
    v.held[0] = a;
    v.held[1] = b;
    int action = navigate(m,mods,&v,edge);
    if (action < 0) memset(r+RNR_VS_OFFSET,0,sizeof v);
    else {
        project(m,&v);
        memcpy(r+RNR_VS_OFFSET,&v,sizeof v);
    }
    return action;
}

int rnr_versus_advance(JSV10_2Machine *m, int action) {
    if (m->wram[0x355] == SHOP_OPTIONS) return rnr_options_advance(m,action);
    if (m->wram[0x355] == SHOP_DEALER) return rnr_dealer_tick(m,action);
    return rnr_menu_tick(m,action-QUIET);
}

void rnr_versus_latch(uint8_t *r, const uint16_t held[4]) {
    if (!rnr_versus_active(r)) return;
    RnrVersus v;
    memcpy(&v,r+RNR_VS_OFFSET,sizeof v);
    for (unsigned i=0; i<2; ++i) v.held[i] &= held[i];
    if (v.page == OPTIONS) rnr_options_latch(r,held);
    memcpy(r+RNR_VS_OFFSET,&v,sizeof v);
}

void rnr_versus_mix(uint8_t *r, int16_t *left, int16_t *right) {
    if (!rnr_versus_active(r)) return;
    RnrCallouts voice;
    uint8_t *p = r + RNR_VS_OFFSET + offsetof(RnrVersus,voice);
    if (!p[offsetof(RnrCallouts,enabled)]) return;
    memcpy(&voice,p,sizeof voice);
    rnr_callouts_mix(&voice,left,right);
    /* A confirmed name may extend past the fade into the next visit.
       Podium playback must stay armed between the award animations. */
    if (r[0x355] != 18 && voice.word == 255 && !voice.duck) voice.enabled = 0;
    memcpy(p,&voice,sizeof voice);
}
