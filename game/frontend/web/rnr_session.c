#include <emscripten/emscripten.h>
#include <emscripten/heap.h>
#include <stddef.h>
#include <string.h>
#include "rnr_session.h"
#include "rnr_timeline.h"
#include "rnr_career.h"
#include "rnr_mods.h"
#include "rnr_roster.h"
#include "rnr_tour.h"
#ifdef RNR_INDEPENDENT
#include "rnr_race_host.h"
#include "rnr_opening.h"
#include "rnr_flow.h"
#include "rnr_versus.h"
#include "rnr_options.h"
#include "rnr_password.h"
#include "rnr_driver_menu.h"
#include "rnr_shop.h"
#include "rnr_podium.h"
#include "rnr_review.h"
#include "rnr_results_art.h"
#include "rnr_garage_art.h"
#include "rnr_driver_art.h"
#endif

/* The immutable presentation view in new-game.js mirrors this word layout.
   Input samples are consumed each tick. Only input gates survive a restore. */
typedef struct {
    RnrCareer career;
    uint32_t events[6];
    uint32_t choice, seats, setup, locked, confirm_frames, awaiting_neutral;
    uint32_t disarmed[4];
    /* Keep word 85 in the existing little-endian browser layout. The
       upper bytes used to be zero. P3/P4 need their own retirement flags
       between the confirmed handoff and the final podium permutation. */
    uint8_t has_pre_grid, retired;
    uint16_t reserved;
} Session;
typedef struct {
    uint32_t check, version;
    Session value;
} SessionSlot;
_Static_assert(sizeof(RnrCareer) == 69 * 4 && sizeof(SessionSlot) == 88 * 4,
               "Update browser session ABI and snapshot version");
static RockNRollRacingRecomp *game;
static RnrCareerRules rules;
const RnrCareerRules *rnr_session_rules(void) { return &rules; }
unsigned rnr_session_player_limit(void) {
    return rnr_career_player_limit(&rules);
}
/* Password entry identifies an existing driver and skips the picker. */
unsigned rnr_session_count_rows(void) {
    const uint8_t *r = rnr_recomp_ram(game);
    return r && (r[0x31b] || r[0x31c]) ? rnr_session_player_limit() : 2;
}
static Session s;
RnrCareer *rnr_session_career(void) { return &s.career; }
unsigned rnr_session_retired(void) { return s.retired; }
static uint16_t held[4], tapped[4];
/* A held input preference, never a console button or a press edge. */
static unsigned auto_gas;
static RnrTour *const tour = &rnr_tour_state;

static void clear_samples(void) {
    memset(held, 0, sizeof(held));
    memset(tapped, 0, sizeof(tapped));
    auto_gas = 0;
}

static int sync_profiles(void) {
    for (unsigned i = 0; i < 2; ++i) {
        const RnrCareerDriver *d = &s.career.drivers[i];
        if (!rnr_recomp_profile(game, i + 2, d->hero, d->model, rnr_career_pack(d))) return 0;
    }
    return rnr_recomp_points(game, s.career.drivers[0].points, s.career.drivers[1].points);
}

static void counters(uint32_t *out) {
    for (unsigned i = 0; i < 6; ++i) out[i] = rnr_recomp_event(game, i);
}

int rnr_session_init(RockNRollRacingRecomp *instance, int restart) {
    unsigned seats = restart ? s.seats : 2, locked = restart && s.locked;
    uint32_t hidden = restart ? rules.hidden : 0;
#ifdef RNR_INDEPENDENT
    if (!restart) rnr_grid_damage(NULL,0);
#endif
    game = instance;
    clear_samples();
    memset(&s, 0, sizeof(s));
    s.seats = seats;
    s.locked = locked;
    rnr_tour_start(restart ? tour->mode : 0, restart ? tour->target : 0);
    rnr_career_rules(&rules, rnr_recomp_gameplay(game), rnr_recomp_roster(game));
    if (!rnr_career_hide(&rules,hidden)) return 0;
    rnr_career_init(&s.career, &rules);
    memset(rnr_recomp_menu(game), 0, sizeof(RnrMenus));
    counters(s.events);
    return sync_profiles();
}

EMSCRIPTEN_KEEPALIVE const Session *rnr_play_view(void) { return &s; }

#ifdef RNR_INDEPENDENT
/* Set after installing driver assets, before entering a game. A hidden ID
   still names the same driver in the AI roster, announcements and results. */
EMSCRIPTEN_KEEPALIVE int rnr_hidden_drivers(unsigned mask) {
    if (!game) return 0;
    if (rules.hidden == mask) return 1;
    if (s.choice || s.setup || rnr_recomp_ram(game)[0xbff] || rnr_running()) return 0;
    return rnr_career_hide(&rules,mask);
}
#endif

/* Only the worker reads these projections. They are overwritten on demand,
   never serialized, and cannot advance a race or consume input. */
EMSCRIPTEN_KEEPALIVE unsigned rnr_play_status(void) {
    const uint8_t *r = rnr_recomp_ram(game), *u = rnr_recomp_menu(game);
    unsigned hero = r[0x2b0], turn = u[1] ? u[1] : r[0x33c];
#ifdef RNR_INDEPENDENT
    if (rnr_driver_menu()) hero = rnr_driver_menu()->hero;
    if (rnr_review()) turn = rnr_review()->player;
    if (rnr_wheel_active(r)) turn = rnr_prize_view()->player;
#endif
    return turn | (unsigned)r[0x355] << 8 |
           hero << 16 | (unsigned)u[2] << 24;
}

EMSCRIPTEN_KEEPALIVE const uint32_t *rnr_play_milestone(void) {
    static uint32_t mark[14];
    const uint8_t *r = rnr_recomp_ram(game);
    mark[0] = s.events[0]; mark[1] = s.events[1];
    mark[2] = s.events[4]; mark[3] = s.events[5];
    mark[4] = rnr_recomp_menu(game)[3];
    mark[5] = s.career.results == 1;
#ifdef RNR_INDEPENDENT
    if (rnr_wheel_active(r)) mark[5] |= rnr_prize_view()->phase << 8;
#endif
    for (unsigned i = 0; i < 8; ++i) mark[6+i] = r[0xe06+i];
    return mark;
}

/* The fourth finisher has no podium card. Solo continuation may belong to
   P2 even though the engine only uses car zero. Reject incomplete results. */
static unsigned fourth_player(const uint8_t *r) {
    if (r[0x355] != 18 || r[0x356] != 6 || !rnr_roster_career(r)) return 0;
    unsigned car = 4, seen = 0;
    for (unsigned i = 0; i < 4; ++i) {
        unsigned rank = r[0xc39+i];
        if (rank > 3 || (seen & (1u << rank))) return 0;
        seen |= 1u << rank;
        if (rank == 3) car = i;
    }
    if (car >= (r[0xbff] == 1 ? 1 : s.seats) || (car < 2 && r[0xe1c+car])) return 0;
#ifdef RNR_INDEPENDENT
    if (rnr_podium() && (rnr_podium()->retired & (1u<<car))) return 0;
#endif
    return r[0x33b] ? 2 : car+1;
}

/* Byte layout consumed by menuView in new-game.js. Only the 21 on-screen
   objects and the two globe palettes are needed by the HD art matcher. */
typedef struct {
    uint8_t mode, player, hero, model, paint, planet, brightness, selector;
    uint8_t title, labels, winner, fourth, globe_phase, palette_ready;
    int16_t globe_left;
    uint8_t models[3], paints[3], ranks[4];
    int8_t drivers[4];
    uint8_t sprites[21*4], globe[32], earth[32];
} MenuView;
_Static_assert(sizeof(MenuView) == 178 && offsetof(MenuView, sprites) == 30 &&
               offsetof(MenuView, globe) == 114, "Update menuView in new-game.js");

EMSCRIPTEN_KEEPALIVE const MenuView *rnr_menu_view(void) {
    static MenuView v;
    const uint8_t *r = rnr_recomp_ram(game);
    unsigned turn = rnr_recomp_menu(game)[1], slot = r[0x33c] & 1;
    unsigned mode = r[0x355], selector = r[0x2d4] | (unsigned)r[0x2d5] << 8;
    v.mode = mode;
    v.player = turn ? turn : (r[0xbff] == 1 && r[0x33b] ? 1 : slot);
    v.selector = selector > 1 ? 2 : selector;
    unsigned hero = mode == 24 ? r[0x13b8] + (selector == 1 ? 7 : 0) : r[0x29c+slot];
    v.hero = hero > 255 ? 255 : hero;
    v.model = mode == 4 ? r[0xdf5] : mode == 6 ? r[0xdf2+r[0x2c8]] : r[0x2a0+slot];
    v.paint = mode == 4 ? r[0xe30] : mode == 6 ? r[0xe2d] : r[0x2a2+slot];
    v.planet = r[0x299];
    v.brightness = r[0x35f] & 15;
    v.title = r[0x1501] == 0x55 && r[0x14fe];
    v.labels = !r[0x1501];
    v.winner = r[0x26f];
    v.fourth = fourth_player(r);
    v.globe_phase = r[0x298];
    v.palette_ready = mode == 24 && !selector && !memcmp(r+0x2004,r+0x35c4,28);
    int scroll = (int16_t)(r[0x2c4] | (unsigned)r[0x2c5] << 8);
    int left = 25 - scroll + (!v.globe_phase ? 0 : v.globe_phase <= 3 ? -4 : 4);
    v.globe_left = left < -100 || left > 256 ? -100 : left;
    memcpy(v.models,r+0xdf2,3);
    memcpy(v.paints,r+0xe2d,3);
    memcpy(v.ranks,r+0xc39,4);
    for (int i = 0; i < 4; ++i)
        v.drivers[i] = mode == 18 ? rnr_recomp_voice_driver(game,r[0x20c+i]) : -1;
    memcpy(v.sprites,r+0x13fa,sizeof v.sprites);
    memcpy(v.globe,r+0x35c0,sizeof v.globe);
    memcpy(v.earth,r+0x3500,sizeof v.earth);
#ifdef RNR_INDEPENDENT
    if (rnr_review()) v.player = rnr_review()->player;
    if (rnr_podium()) rnr_results_sprites(v.sprites,rnr_podium()->frame);
    const RnrShop *shop = rnr_shop();
    if (mode == SHOP_DEALER && (shop || rnr_versus_active(r))) {
        RnrShopView view;
        if (shop) view = rnr_dealer_view(r);
        else {
            RnrVersus vs;
            memcpy(&vs,r+RNR_VS_OFFSET,sizeof vs);
            view = rnr_versus_dealer(r,&vs);
        }
        /* HD replacements track the three stock models. The hatch has
           its own native artwork. Never write these positions into WRAM. */
        rnr_shop_layout(&view,rnr_recomp_rom(game));
        v.paint = view.paints[view.slot];
        v.model = view.models[view.slot];
        memcpy(v.models,view.models,3);
        memcpy(v.paints,view.paints,3);
        rnr_shop_sprites(&view,v.sprites);
    }
    if (shop) {
        v.player = shop->player;
        if (mode == SHOP_PARTS) {
            rnr_parts_sprites(v.sprites,rnr_recomp_rom(game),r);
        } else if (mode == SHOP_GARAGE) {
            rnr_garage_sprites(v.sprites,r,shop->ticks);
        }
    }
    if (rnr_versus_active(r) && mode == SHOP_GARAGE) {
        RnrVersus vs;
        memcpy(&vs,r+RNR_VS_OFFSET,sizeof vs);
        v.drivers[1] = vs.opponent;
        rnr_garage_sprites(v.sprites,r,vs.ticks);
    }
    if (rnr_versus_active(r) && mode == 24 && !selector) {
        v.palette_ready = v.hero >= RNR_ROSTER;
        if (v.palette_ready) rnr_driver_palettes(rnr_recomp_rom(game),v.globe,v.earth);
    }
    const RnrDriverMenu *card = rnr_driver_menu();
    if (card) {
        v.hero = card->hero;
        v.player = card->player;
        v.globe_phase = 0;
        v.globe_left = rnr_driver_left();
        v.sprites[4] = 15;
        v.sprites[5] = 118;
        v.sprites[7] = 0x32;
        v.palette_ready = v.hero >= RNR_ROSTER;
        if (v.palette_ready) rnr_driver_palettes(rnr_recomp_rom(game),v.globe,v.earth);
    }
#endif
    return &v;
}

EMSCRIPTEN_KEEPALIVE int rnr_tour(unsigned mode, unsigned target) {
    if (!game) return 0;
    if (mode == tour->mode && target == tour->target) return 1;
    if (tour->phase || tour->races || s.career.champion >= 0 ||
        rnr_recomp_render_count(game)) return 0;
    return rnr_tour_start(mode, target);
}

EMSCRIPTEN_KEEPALIVE const RnrTour *rnr_tour_view(void) { return tour; }

EMSCRIPTEN_KEEPALIVE int rnr_play_count_screen(void) {
    const uint8_t *r = rnr_recomp_ram(game);
    return r && r[0x355] == 12 && r[0x31b] == 1 && !r[0x31c] && !r[0xbff] &&
        !r[0x14fe] && r[0x1501] == 0x55 && r[0x1502] == 0x55;
}

static int difficulty(const uint8_t *r) {
    return r[0x355] == 12 && r[0x31b] == 1 && !r[0x31c] && r[0xbff] == 2;
}

EMSCRIPTEN_KEEPALIVE int rnr_play_multiplayer(void) {
    const uint8_t *r = rnr_recomp_ram(game);
    return r && r[0xbff] == 2 && (!r[0xf0e] || difficulty(r));
}

EMSCRIPTEN_KEEPALIVE void rnr_play_release(void) {
    if (s.career.menu_count)
        for (unsigned i = 2; i < s.seats; ++i) if (held[i]) s.disarmed[i] = 1;
    clear_samples();
    if (s.seats > 2) rnr_recomp_release_drivers(game);
}

EMSCRIPTEN_KEEPALIVE void rnr_play_input(uint16_t a, uint16_t b, uint16_t c, uint16_t d) {
    if (s.setup) return;
    const uint16_t masks[] = {a, b, c, d};
    auto_gas = 0;
    for (unsigned i = 0; i < s.seats; ++i) {
        uint16_t buttons = masks[i] & RNR_PAD_BUTTONS;
        if (masks[i] & RNR_PAD_AUTO_GAS) auto_gas |= 1u << i;
        if (s.awaiting_neutral & (1u << i)) {
            if (!buttons) s.awaiting_neutral &= ~(1u << i);
        } else if (s.disarmed[i] && s.career.menu_count) {
            if (!buttons) s.disarmed[i] = 0;
        } else {
            tapped[i] |= buttons & ~held[i];
            held[i] = buttons;
        }
    }
}

EMSCRIPTEN_KEEPALIVE void rnr_play_setup_done(int proceed) {
    if (!s.setup) return;
    s.setup = 0;
    rnr_play_release();
    s.awaiting_neutral = (1u << s.seats) - 1;
    s.confirm_frames = proceed ? 3 : 0;
}

static unsigned limited_seats(void) {
    unsigned limit = rnr_session_player_limit();
    return s.seats < limit ? s.seats : limit;
}

EMSCRIPTEN_KEEPALIVE void rnr_play_lock(int locked) {
    s.locked = !!locked;
    if (s.locked && s.choice) s.choice = limited_seats();
}

EMSCRIPTEN_KEEPALIVE int rnr_play_select(unsigned n) {
    if (n < 2 || n > rnr_session_player_limit() || !rnr_play_count_screen() || !rnr_recomp_drivers(game,n,0,0)) return 0;
    s.seats = s.choice = n;
    s.setup = 0;
    s.locked = 1;
    rnr_play_release();
    s.confirm_frames = 3;
    return 1;
}

static int resize(void) {
    const uint8_t *r = rnr_recomp_ram(game);
    rnr_career_resize(&s.career, &rules, s.seats, r);
    if (r[0xbff] == 2 && !r[0x31c] && rnr_recomp_race(game) && !r[0xbfe]) s.career.entrants = s.seats;
    return sync_profiles();
}

EMSCRIPTEN_KEEPALIVE int rnr_play_drivers(unsigned n) {
    /* Solo play still needs the two physical controller ports. */
    if (n < 2 || (n > 2 && n > rnr_session_player_limit()) || !rnr_recomp_drivers(game,n,0,0)) return 0;
    s.seats = n;
    if (s.choice) s.choice = limited_seats();
    unsigned count = s.career.native_count;
    if (count && !s.career.phase) rnr_recomp_menu(game)[0] = count < n ? count : n;
    if (!resize()) return 0;
    /* Disarm held buttons against the new garage, including late joins. */
    rnr_play_release();
    return 1;
}

/* Translate the machine's edge counters exactly once, including during
   replay. Rewinding restores both sides of each counter comparison. */
enum { ADVANCED = 1, CHANGED = 2, SETUP = 4, COUNT = 8, SOLO = 16 };

/* The original career stores hero numbers for human seats only. Resolve
   computer names just once per race, using the podium's voice mapping. */
static int tour_step(RnrCareer *c, uint8_t *r) {
    if (tour->phase == RNR_TOUR_WAIT) {
        const JSV10_2Machine *m = rnr_recomp_render_state(game);
        if (!m) return 0;
        tour->humans = r[0xbff] == 1 ? 1 : s.seats;
        for (unsigned car = 0; car < 4; ++car) {
            int id = rnr_recomp_voice_driver(game, r[0x20c+car]);
            tour->drivers[car].hero = id < 0 ? 0 : id;
        }
        tour->phase = RNR_TOUR_GRID;
        return 1;
    }
    if (tour->phase == RNR_TOUR_GRID) {
        if (!rnr_roster_career(r) || !rnr_tour_score(tour, c, r, s.retired)) return 0;
        c->results = 1;
        return 1;
    }
    if (r[0x355] == 0x12) return 0;
    rnr_tour_finish(tour, c);
    return 1;
}

static int track(unsigned turn) {
    uint32_t now[6];
    counters(now);
    uint8_t *u = rnr_recomp_menu(game);
    uint8_t *r = rnr_recomp_ram(game);
    RnrCareer *c = &s.career;
    int changed = 0;
    if (now[0] != s.events[0]) {
        rnr_career_init(c, &rules);
        if (tour->mode) rnr_tour_start(tour->mode, tour->target);
        s.has_pre_grid = s.retired = 0;
        memset(u, 0, sizeof(RnrMenus));
        if (s.seats > 2) {
            u[0] = c->native_count = s.seats;
            u[2] = 1;
        }
        changed = 1;
    }
    if (c->native_count) {
        if (turn && turn != u[1]) {
            rnr_career_finish_turn(c, u, turn);
            changed = 1;
        }
        if (c->turn != u[1] || c->phase != u[2]) {
            c->turn = u[1];
            c->phase = u[2];
            changed = 1;
        }
    }
    if (now[4] != s.events[4]) {
        c->drivers[0].points = c->drivers[1].points = 0;
        if (c->native_count) rnr_career_credit(c, u);
        changed = 1;
    }
    if (now[1] != s.events[1]) {
        s.retired = 0;
        rnr_career_begin(c, &rules, s.seats, r);
        s.has_pre_grid = 1;
        memset(s.disarmed, 0, sizeof(s.disarmed));
        changed = 1;
    }
    if (now[5] != s.events[5]) {
        c->champion = r[0x26f];
        changed = 1;
    }
    for (unsigned i = 2; i < 4; ++i) {
        uint32_t bonus = now[i] - s.events[i];
        if (bonus) {
            c->drivers[i-2].bonus += bonus;
            c->drivers[i-2].cash += bonus;
            changed = 1;
        }
    }
    memcpy(s.events, now, sizeof(now));
    int paid = rnr_career_complete(c, &rules, r, s.retired);
    if (paid) {
        c->results = 1;
        changed = 1;
    } else if (c->results == 1 && r[0x355] != 0x12) {
        c->results = 0;
        changed = 1;
    }
    if (tour->mode
#ifdef RNR_INDEPENDENT
        && (!rnr_flow_active(r) || rnr_roster_career(r))
#endif
    ) changed |= tour_step(c, r);
    if (paid) {
        s.retired = 0;
        if (c->native_count) rnr_career_credit(c, u);
    }
    if (!changed) return 0;
    return sync_profiles() ? CHANGED : -1;
}

static unsigned default_count(void) {
    return s.seats > 2 || s.locked ? limited_seats() : 1;
}

static void choose_count(uint8_t *r) {
    unsigned limit = rnr_session_player_limit();
    if (!s.choice || s.locked) s.choice = default_count();
    if (limit > 1 && !s.locked && !s.confirm_frames && (tapped[0] & 0xf00)) {
        s.choice = 1 + (s.choice - 1 + ((tapped[0] & 0xa00) ? limit-1 : 1)) % limit;
        r[0x296] = 1;
        r[0x13b6] = 0;
    }
    r[0x13b8] = s.choice > 1;
    r[0x2c0] = 0x84;
    r[0x2c1] = 3;
}

static int simulate(int replay) {
    RnrCareer *c = &s.career;
    if (c->champion >= 0 || s.setup) return 0;
    if (c->menu_count) {
        int changed = 0;
        for (unsigned i = 2; i < s.seats; ++i) {
#ifdef RNR_INDEPENDENT
            int model = c->drivers[i-2].model;
            uint8_t *ram = rnr_recomp_ram(game);
            changed |= rnr_career_navigate_kit(c,&rules,i-2,tapped[i],rnr_wheel_nitro(ram,i));
            if (model != c->drivers[i-2].model) rnr_wheel_trade(ram,i);
#else
            changed |= rnr_career_navigate(c, &rules, i-2, tapped[i]);
#endif
        }
        if (!changed) return 0;
        return sync_profiles() ? CHANGED : -1;
    }
    s.has_pre_grid = 1;
    c->pre_grid = 0;
    uint8_t *r = rnr_recomp_ram(game);
    unsigned turn = rnr_recomp_menu(game)[1];
    uint16_t pads[4];
    for (unsigned i = 0; i < 4; ++i) pads[i] = held[i] | tapped[i];
    if (auto_gas) rnr_recomp_auto_gas(game, auto_gas, pads, s.seats);
#ifdef RNR_INDEPENDENT
    if (rnr_running() && rnr_running_race()->phase != RACE_PODIUM) {
        if (s.seats > 2 && !rnr_recomp_drivers(game,s.seats,pads[2],pads[3])) return -1;
        int ok = replay ? rnr_recomp_replay(game,pads[0],pads[1]) :
                          rnr_recomp_advance_two_player(game,pads[0],pads[1],1,NULL);
        return ok ? ADVANCED : -1;
    }
    if (rnr_running() && c->entrants > 2)
        s.retired = rnr_running_race()->retired & 12u;
#endif
    uint16_t a = pads[0], b = pads[1];
    unsigned loan = turn;
#ifdef RNR_INDEPENDENT
    if (rnr_wheel_active(r)) loan = 0;
#endif
    if (rnr_play_count_screen()) {
        choose_count(r);
        if (tour->mode && (tour->phase || tour->races))
            rnr_tour_start(tour->mode, tour->target);
        b = 0;
        if (s.confirm_frames) {
            a = s.confirm_frames == 2 ? 0x8000 : 0;
            --s.confirm_frames;
        } else if (s.choice > 1) {
            a = 0;
            if (tapped[0] & 0xd0c0) {
                if (!rnr_recomp_drivers(game,s.choice,0,0)) return -1;
                s.seats = s.choice;
                s.setup = 1;
                rnr_play_release();
                return SETUP;
            }
        } else a &= ~0xf00;
    } else if (difficulty(r)) {
        r[0x2c0] = 0x84;
        r[0x2c1] = 3;
    } else if (loan) {
        if (loan > 3) return -1;
        a = 0;
        b = pads[loan];
    }
    if (s.seats > 2 && !rnr_recomp_drivers(game,s.seats,pads[2],pads[3]))
        return -1;
    if (!(replay ? rnr_recomp_replay(game,a,b) :
                   rnr_recomp_advance_two_player(game,a,b,1,NULL))) return -1;

#ifdef RNR_INDEPENDENT
    rnr_opening_latch(held[0]);
    rnr_driver_latch(held);
    rnr_shop_latch(held);
    if (rnr_flow_active(r)) {
        if (rnr_versus_active(r)) rnr_versus_latch(r,held);
        else if (r[0x355] == 8) rnr_password_latch(r,held);
        else rnr_options_latch(r,held);
    }
    rnr_podium_latch(held);
    rnr_review_latch(held);
    rnr_wheel_latch(r,held);
#endif
    int flags = ADVANCED;
    if (rnr_play_count_screen()) {
        if (!s.choice) s.choice = default_count();
    } else if (s.choice) {
        unsigned n = s.choice < 2 ? 2 : s.choice;
        if (r[0xbff] && !s.locked && s.seats != n) {
            s.seats = n;
            if (!rnr_recomp_drivers(game,n,0,0)) return -1;
            flags |= COUNT;
        }
        if (r[0xbff] == 1) flags |= SOLO;
        s.choice = s.confirm_frames = 0;
    }
    int status = track(turn);
#ifdef RNR_INDEPENDENT
    if (rnr_wheel_active(r) && rnr_prize_view()->phase == WHEEL_WON && !rnr_prize_view()->frame)
        flags |= CHANGED;
#endif
    return status < 0 ? -1 : flags | status;
}

EMSCRIPTEN_KEEPALIVE int rnr_play_local(void) {
    int result = simulate(0);
    memset(tapped, 0, sizeof(tapped));
    return result;
}

EMSCRIPTEN_KEEPALIVE int rnr_play_step(uint16_t a, uint16_t b, uint16_t c, uint16_t d,
                                      uint16_t pa, uint16_t pb, uint16_t pc, uint16_t pd,
                                      int replay) {
    const uint16_t masks[] = {a, b, c, d}, edges[] = {pa, pb, pc, pd};
    auto_gas = 0;
    for (unsigned i = 0; i < 4; ++i) {
        if (masks[i] & RNR_PAD_AUTO_GAS) auto_gas |= 1u << i;
        held[i] = masks[i] & RNR_PAD_BUTTONS;
        tapped[i] = edges[i] & RNR_PAD_BUTTONS;
    }
    int result = simulate(replay);
    clear_samples();
    return result;
}

/* The final podium and the first menu tick require confirmed input.
   This keeps the menu and career immutable while any fast slot is live. */
int rnr_ring_ready(void) {
#ifdef RNR_INDEPENDENT
    if (rnr_race_slots())
        return rnr_running() && !rnr_flow_demo(rnr_recomp_ram(game)) && rnr_running_race()->phase != RACE_PODIUM;
#endif
    return rnr_recomp_render_count(game) != 0;
}

EMSCRIPTEN_KEEPALIVE size_t rnr_ring_stride(void) {
#ifdef RNR_INDEPENDENT
    if (rnr_race_slots()) return rnr_recomp_fast_size();
#endif
    return rnr_session_size();
}

int rnr_ring_write(void *slot) {
#ifdef RNR_INDEPENDENT
    if (rnr_race_slots()) return rnr_recomp_fast_write(game,slot);
#endif
    return rnr_session_write(slot,rnr_session_size());
}

int rnr_ring_read(const void *slot) {
#ifdef RNR_INDEPENDENT
    if (rnr_race_slots()) {
        clear_samples();
        return rnr_recomp_fast_read(game,slot);
    }
#endif
    return rnr_session_read(slot,rnr_session_size());
}

/* Append a fixed, pointer-free record to the existing machine slot. The
   outer checksum binds the session to this exact machine and rules pack.
   Keep the inner format intact to verify input journals from older builds. */
EMSCRIPTEN_KEEPALIVE size_t rnr_classic_size(void) {
    return rnr_recomp_state_size() + sizeof(SessionSlot) + (tour->mode ? sizeof(RnrTour) : 0);
}

size_t rnr_session_size(void) {
    size_t size = rnr_classic_size();
#ifdef RNR_INDEPENDENT
    _Static_assert(sizeof(RnrShop) <= sizeof(RnrRunning) && sizeof(RnrShop)%4 == 0,
                   "Shop turn must fit in the existing race trailer");
    _Static_assert(sizeof(RnrDriverMenu) <= sizeof(RnrRunning) && sizeof(RnrDriverMenu)%4 == 0,
                   "Driver selection must fit in the existing race trailer");
    if (rnr_race_slots()) size += (sizeof(RnrRunning)+7u) & ~(size_t)7u;
#endif
    return size;
}

static uint32_t hash_words(uint32_t hash, const void *value, size_t size) {
    const uint8_t *bytes = value;
    for (size_t i = 0; i < size; i += 4) {
        uint32_t part;
        memcpy(&part, bytes+i, sizeof(part));
        hash = (hash ^ part) * UINT32_C(16777619);
    }
    return hash;
}

/* Tour slots alone have a v3 trailer. Original sessions retain their v2
   size and exact checksums, including historical journal checkpoints. */
static uint32_t session_check(uint32_t hash, const Session *value, const RnrTour *v) {
    /* Keep stock journals byte-identical, and reject a saved selector from
       another preset even when both profiles contain the same driver media. */
    if (rules.hidden) hash = hash_words(hash,&rules.hidden,sizeof rules.hidden);
    hash = hash_words(hash, value, sizeof(*value));
    return tour->mode ? hash_words(hash, v, sizeof(*v)) : hash;
}

static uint32_t slot_check(uint32_t hash, const Session *value, const RnrTour *v) {
    uint32_t check = session_check(hash,value,v);
#ifdef RNR_INDEPENDENT
    if (rnr_running()) check = hash_words(check,rnr_running(),sizeof(RnrRunning));
    else if (rnr_opening()) check = hash_words(check,rnr_opening(),sizeof(RnrOpening));
    else if (rnr_review()) check = hash_words(check,rnr_review(),sizeof(RnrReview));
    else if (rnr_podium()) check = hash_words(check,rnr_podium(),sizeof(RnrPodium));
    else if (rnr_shop()) check = hash_words(check,rnr_shop(),sizeof(RnrShop));
    else if (rnr_driver_menu()) check = hash_words(check,rnr_driver_menu(),sizeof(RnrDriverMenu));
#endif
    return check;
}

uint32_t rnr_session_hash(void) {
    return slot_check(rnr_recomp_state_hash(game), &s, tour);
}

int rnr_session_write(void *data, size_t size) {
    return rnr_session_write_hashed(data, size, NULL);
}

int rnr_session_write_hashed(void *data, size_t size, uint32_t *hash) {
    size_t base = rnr_recomp_state_size();
    if (size != rnr_session_size() || !rnr_recomp_state_write(game,data,base)) return 0;
    SessionSlot *slot = (SessionSlot *)((uint8_t *)data + base);
    slot->value = s;
    slot->version = tour->mode ? 3 : 2;
    if (tour->mode) memcpy(slot+1, tour, sizeof(*tour));
#ifdef RNR_INDEPENDENT
    if (size > rnr_classic_size()) {
        uint8_t *record = (uint8_t *)data + rnr_classic_size();
        memset(record,0,size-rnr_classic_size());
        if (rnr_running()) {
            slot->version += 2;
            memcpy(record,rnr_running(),sizeof(RnrRunning));
        } else if (rnr_opening()) {
            slot->version += 12; /* v14 standard, v15 tour */
            memcpy(record,rnr_opening(),sizeof(RnrOpening));
        } else if (rnr_driver_menu()) {
            slot->version += 4; /* v6 standard, v7 tour */
            memcpy(record,rnr_driver_menu(),sizeof(RnrDriverMenu));
        } else if (rnr_review()) {
            slot->version += 10; /* v12 standard, v13 tour */
            memcpy(record,rnr_review(),sizeof(RnrReview));
        } else if (rnr_podium()) {
            slot->version += 8; /* v10 standard, v11 tour */
            memcpy(record,rnr_podium(),sizeof(RnrPodium));
        } else if (rnr_shop()) {
            slot->version += 6; /* v8 standard, v9 tour */
            memcpy(record,rnr_shop(),sizeof(RnrShop));
        }
    }
#endif
    slot->check = slot_check(*(const uint32_t *)data, &s, tour);
    if (hash) *hash = slot->check;
    return 1;
}

int rnr_session_read(const void *data, size_t size) {
    size_t base = rnr_recomp_state_size();
    if (!data || ((uintptr_t)data & 7u) || (size != rnr_session_size() && size != rnr_classic_size())) return 0;
    const SessionSlot *slot = (const SessionSlot *)((const uint8_t *)data + base);
    const Session *v = &slot->value;
    const RnrTour *saved = (const RnrTour *)(slot+1);
    uint32_t check = session_check(*(const uint32_t *)data,v,saved);
    unsigned version = tour->mode ? 3u : 2u;
#ifdef RNR_INDEPENDENT
    const RnrRunning *record = NULL;
    const RnrOpening *opening = NULL;
    const RnrDriverMenu *card = NULL;
    const RnrPodium *podium = NULL;
    const RnrReview *review = NULL;
    const RnrShop *shop = NULL;
    if (size > rnr_classic_size()) {
        const uint8_t *start = (const uint8_t *)data + rnr_classic_size();
        size_t used = 0;
        if (slot->version == version+2) {
            version += 2;
            record = (const RnrRunning *)start;
            used = sizeof(*record);
            check = hash_words(check,record,used);
        } else if (slot->version == version+12) {
            version += 12;
            opening = (const RnrOpening *)start;
            used = sizeof(*opening);
            check = hash_words(check,opening,used);
        } else if (slot->version == version+4) {
            version += 4;
            card = (const RnrDriverMenu *)start;
            used = sizeof(*card);
            check = hash_words(check,card,used);
        } else if (slot->version == version+10) {
            version += 10;
            review = (const RnrReview *)start;
            used = sizeof(*review);
            check = hash_words(check,review,used);
        } else if (slot->version == version+8) {
            version += 8;
            podium = (const RnrPodium *)start;
            used = sizeof(*podium);
            check = hash_words(check,podium,used);
        } else if (slot->version == version+6) {
            version += 6;
            shop = (const RnrShop *)start;
            used = sizeof(*shop);
            check = hash_words(check,shop,used);
        }
        for (; used < size-rnr_classic_size(); ++used) if (start[used]) return 0;
    }
#endif
    if (slot->version != version || slot->check != check ||
        (tour->mode && !rnr_tour_valid(saved, rules.hero_count, v->career.champion)) ||
        v->choice > rnr_session_player_limit() || v->seats < 2 ||
        (v->seats > 2 && v->seats > rnr_session_player_limit()) || v->setup > 1 ||
        v->locked > 1 || v->confirm_frames > 3 || v->awaiting_neutral > 15 ||
        v->has_pre_grid > 1 || v->reserved || (v->retired & ~12u) ||
        !rnr_career_valid(&v->career, &rules) || (v->retired >> v->career.entrants)) return 0;
    for (unsigned i = 0; i < 4; ++i) if (v->disarmed[i] > 1) return 0;
#ifdef RNR_INDEPENDENT
    if (opening && !rnr_recomp_valid_opening(data,opening)) return 0;
    if (review && !rnr_recomp_valid_review(data,review,v->seats,tour->mode,
                                            rules.hero_count,v->career.champion)) return 0;
    if (podium && !rnr_recomp_valid_podium(data,podium,v->seats)) return 0;
    if (shop && !rnr_recomp_valid_shop(data,shop,rules.hero_count)) return 0;
    if (!rnr_recomp_valid_flow(data,rules.hero_count)) return 0;
    if (card && !rnr_recomp_valid_card(data,card,rules.hero_count)) return 0;
#endif
    if (!rnr_recomp_state_read(game,data,base)) return 0;
#ifdef RNR_INDEPENDENT
    if (!rnr_recomp_restore_grid(game,record)) return 0;
    rnr_opening_restore(opening);
    rnr_driver_restore(card);
    rnr_shop_restore(shop);
    rnr_podium_restore(podium);
    rnr_review_restore(review);
#endif
    s = *v;
    if (tour->mode) *tour = *saved;
    clear_samples();
    return 1;
}

#ifndef RNR_FAMILY
/* Local saves retain their in-game options. The live controller assignments
   and pressed buttons belong to the present browser, even across loads. */
EMSCRIPTEN_KEEPALIVE unsigned rnr_play_settings(void) {
    return rnr_recomp_settings(game);
}

EMSCRIPTEN_KEEPALIVE int rnr_play_resume(const void *data, size_t size, unsigned seats) {
    if ((size != rnr_session_size() && size != rnr_classic_size()) || !data || ((uintptr_t)data & 7u) ||
        size > emscripten_get_heap_size() || (uintptr_t)data > emscripten_get_heap_size()-size) return 0;
    const SessionSlot *slot = (const SessionSlot *)((const uint8_t *)data + rnr_recomp_state_size());
    unsigned locked = s.locked;
    if (slot->value.seats != seats || slot->value.setup || !rnr_session_read(data,size)) return 0;
    rnr_play_lock(locked);
    rnr_play_release();
    if (s.career.menu_count) s.disarmed[2] = s.disarmed[3] = 1;
    return 1;
}

#ifndef RNR_NATIVE_ONLY
/* Old local saves have a separate JS career and a copy of the menu banks.
   Decode into staging memory, validate before accepting the machine file. */
static struct {
    RnrCareer career;
    RnrMenus menus;
} legacy;

EMSCRIPTEN_KEEPALIVE void *rnr_play_legacy(void) {
    memset(&legacy, 0, sizeof(legacy));
    rnr_career_init(&legacy.career, &rules);
    return &legacy;
}

EMSCRIPTEN_KEEPALIVE int rnr_play_import(unsigned choice, unsigned seats, int circuit, int speed) {
    RnrMods settings = {0};
    unsigned count = legacy.menus.count, turn = legacy.menus.turn;
    if (tour->mode || seats < 2 || seats > 4 || !rnr_mods_set(&settings,circuit,speed) ||
        choice > 4 || count == 1 || count > 4 || (turn && (turn < 2 || turn >= count)) ||
        legacy.menus.phase > 3 || !rnr_career_valid(&legacy.career, &rules)) return 0;
    char error[256];
    if (!rnr_recomp_snapshot_load(game,"/race.scsnap",error,sizeof(error))) return 0;
#ifdef RNR_INDEPENDENT
    rnr_race_reset();
    rnr_opening_restore(NULL);
    rnr_driver_reset();
    rnr_shop_reset();
    rnr_podium_restore(NULL);
    rnr_review_restore(NULL);
#endif
    s.seats = seats;
    rnr_recomp_set_mods(game,circuit,speed);
    rnr_recomp_release_drivers(game);
    rnr_recomp_drivers(game,s.seats,0,0);
    s.career = legacy.career;
    s.retired = 0;
    memcpy(rnr_recomp_menu(game), &legacy.menus, sizeof(legacy.menus));
    s.setup = s.confirm_frames = s.awaiting_neutral = 0;
    s.choice = rnr_play_count_screen() ? choice : 0;
    s.has_pre_grid = 1;
    counters(s.events);
    clear_samples();
    memset(s.disarmed, 0, sizeof(s.disarmed));
    if (!resize()) return 0;
    if (s.career.menu_count) s.disarmed[2] = s.disarmed[3] = 1;
    return 1;
}
#endif
#endif
