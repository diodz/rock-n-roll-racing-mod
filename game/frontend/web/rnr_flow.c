#include "rnr_flow.h"
#include "rnr_fleet.h"
#include "rnr_grid12.h"
#include "rnr_driver_menu.h"
#include "rnr_opening.h"
#include "rnr_options.h"
#include "rnr_password.h"
#include "rnr_podium.h"
#include "rnr_race_host.h"
#include "rnr_resource.h"
#include "rnr_results.h"
#include "rnr_review.h"
#include "rnr_roster.h"
#include "rnr_series.h"
#include "rnr_session.h"
#include "rnr_sound.h"
#include "rnr_sprite12.h"
#include "rnr_standings.h"
#include "rnr_tour.h"
#include "rnr_versus.h"
#include <emscripten/emscripten.h>
#include <stddef.h>
#include <string.h>

typedef struct {
    uint8_t magic[4], scene, mandatory, grid, song;
    RnrCallouts voice;
    /* Appended in the zero-filled checkpoint page. Older saves keep B then A. */
    uint8_t single_division;
    RnrWheel wheel;
    /* Stock profiles and passwords only have two bits per part. Extra
       tiers belong to the driver, even while P3/P4 borrow P2's garage. */
    uint8_t advanced[4][2];
} Flow;
_Static_assert(sizeof(Flow) <= 256, "Scene control exceeds checkpoint allocation");
static int enabled, legacy_divisions, wheel_skills;

EMSCRIPTEN_KEEPALIVE void rnr_wheel_skills(int value) { wheel_skills = !!value; }

int rnr_wheel_skills_active(const uint8_t *r) {
    return wheel_skills && rnr_flow_active(r) && r[FLOW_OFFSET+offsetof(Flow,scene)] == FLOW_CAREER;
}

unsigned rnr_advanced_level(const uint8_t *r, unsigned seat, unsigned kind) {
    if (!rnr_wheel_skills_active(r) || seat >= 4 || (kind != 0 && kind != 2)) return 0;
    return r[FLOW_OFFSET+offsetof(Flow,advanced)+2*seat+kind/2];
}

void rnr_advanced_buy(uint8_t *r, unsigned seat, unsigned kind) {
    if (rnr_wheel_skills_active(r) && seat < 4 && (kind == 0 || kind == 2))
        ++r[FLOW_OFFSET+offsetof(Flow,advanced)+2*seat+kind/2];
}

/* The controller owns the entire wheel including its per-planet ledger.
   A save made during an animation needs no browser state to resume. */
static RnrWheel *wheel(uint8_t *r) {
    return (RnrWheel *)(void *)(r+FLOW_OFFSET+offsetof(Flow,wheel));
}
void rnr_wheel_latch(uint8_t *r, const uint16_t held[4]) {
    if (!rnr_wheel_active(r)) return;
    RnrWheel *w = wheel(r);
    if (w->spin.phase == WHEEL_READY) w->held = held[w->spin.player];
}
int rnr_wheel_active(const uint8_t *r) {
    return rnr_flow_active(r) && r[0x355] == WHEEL_SCREEN;
}

extern const uint8_t *rnr_career_ram(void);
EMSCRIPTEN_KEEPALIVE const RnrSpin *rnr_prize_view(void) {
    const uint8_t *r = rnr_career_ram();
    return rnr_wheel_active(r) ? (const RnrSpin *)(const void *)(r+FLOW_OFFSET+offsetof(Flow,wheel)) : NULL;
}

void rnr_trade_in(uint8_t *r, unsigned player) {
    if (!rnr_flow_active(r) || player >= 4) return;
    wheel(r)->nitro[player] = 0;
    memset(r+FLOW_OFFSET+offsetof(Flow,advanced)+2*player,0,2);
}

unsigned rnr_wheel_nitro(const uint8_t *r, unsigned player) {
    if (!rnr_flow_active(r) || r[FLOW_OFFSET+4] != FLOW_CAREER || player >= 4) return 0;
    return r[FLOW_OFFSET+offsetof(Flow,wheel)+offsetof(RnrWheel,nitro)+player];
}

EMSCRIPTEN_KEEPALIVE unsigned rnr_prize_button(unsigned player) {
    return rnr_wheel_nitro(rnr_career_ram(),player);
}

/* Input journals replay from the title and need their original schedule. */
EMSCRIPTEN_KEEPALIVE void rnr_legacy_divisions(int value) {
    legacy_divisions = !!value;
}

int rnr_flow_single(const uint8_t *r) {
    return rnr_flow_active(r) && r[FLOW_OFFSET+offsetof(Flow,single_division)] == 1;
}

static void begin_schedule(uint8_t *r, Flow *f) {
    memset(&f->wheel,0,sizeof f->wheel);
    memset(f->advanced,0,sizeof f->advanced);
    f->single_division = !legacy_divisions && !rnr_tour_state.mode;
    /* The existing A review already offers travel or the final trophy. */
    if (f->single_division) r[0x29a] = 0;
}

EMSCRIPTEN_KEEPALIVE int rnr_native_flow(int value) {
    return enabled = value && rnr_race_slots();
}

int rnr_flow_enabled(void) { return enabled; }

int rnr_flow_valid(const uint8_t *r, unsigned count) {
    if (!rnr_flow_active(r)) return 1;
    Flow f;
    memcpy(&f,r+FLOW_OFFSET,sizeof f);
    for (unsigned i=0; i<4; ++i)
        if (f.advanced[i][0] > 2 || f.advanced[i][1] > 2) return 0;
    if (!rnr_wheel_valid(&f.wheel,r) || (f.wheel.spin.phase && f.scene != FLOW_CAREER)) return 0;
    if (f.scene < FLOW_INTRO || f.scene > FLOW_VERSUS || f.mandatory > 1 ||
        f.grid > 1 || f.song < 3 || f.song > 7 || r[0x35f] > 15 ||
        r[0x33c] > 1 || r[0xbff] > 2 || r[0x299] > 6 || r[0x29a] > 1 ||
        f.single_division > 1 || (f.single_division && (f.scene != FLOW_CAREER || r[0x29a])) ||
        f.voice.enabled > 1 || f.voice.phase >= 4096 || f.voice.duck > 1024) return 0;
    if (f.scene == FLOW_VERSUS) {
        if (r[0x31c] != 1 || !r[0xbff]) return 0;
        /* The shared menu record is cleared only between Ready and the
           podium. A missing page on any other screen cannot be resumed. */
        if (f.grid || r[0x355] == 2)
            return !r[RNR_VS_OFFSET] && r[0x355] == (f.grid ? 0 : 2);
        return rnr_versus_valid(r,count);
    }
    if (rnr_versus_active(r)) return 0;
    return r[0x355] != 8 || rnr_password_valid(r);
}

void rnr_flow_mix(uint8_t *r, int16_t *left, int16_t *right) {
    rnr_options_mix(r,left,right);
    rnr_versus_mix(r,left,right);
    uint8_t *src = r+FLOW_OFFSET+offsetof(Flow,voice);
    RnrCallouts v;
    memcpy(&v,src,sizeof v);
    if (!v.enabled) return;
    rnr_callouts_mix(&v,left,right);
    if (v.word == 255 && !v.duck) v.enabled = 0;
    memcpy(src,&v,sizeof v);
}

static void title(uint8_t *r) {
    /* Returning from a demo or Versus starts a fresh selection without
       losing the three sound preferences or the audio handshake. */
    memset(r+0x200,0,0x133);
    memset(r+0x336,0,0x1500-0x336);
    memset(r+0x1fa00,0,0x300);
    r[0x29a] = r[0x29d] = 1;
    r[0x2a0] = r[0x2a1] = 8;
    r[0x2a2] = 4;
    r[0x26f] = 255;
    r[0x355] = 12;
    r[0x35f] = 15;
    r[0xf0e] = 1;
    r[0x2c0] = 0x7f;
    r[0x2c1] = 2;
    memset(r+0x1f45,0x8f,10);
    rnr_opening_restore(NULL);
}

/* Only the outgoing scene fades. The new card acquires its input latch
   at full brightness, so a held confirm cannot buy the next car. */
static void driver(JSV10_2Machine *m, RnrMods *mods, const uint16_t *pads) {
    uint8_t *r = m->wram;
    r[0x355] = 24;
    r[0x356] = 4;
    r[0x35f] = 15;
    r[0x13b8] = r[0x2d4] = r[0x2d5] = 0;
    rnr_driver_transition(m,mods,1,pads[0],pads[1]);
}

static void new_career(JSV10_2Machine *m, RnrMods *mods, const uint16_t *pads) {
    uint8_t *r = m->wram;
    mods->series_round = mods->series_busy = 0;
    mods->points[0] = mods->points[1] = 0;
    memset(&mods->menus,0,sizeof mods->menus);
    if (r[0xbff] == 2) ++mods->career_requests;
    unsigned cash = rnr_session_rules()->starting_cash;
    for (unsigned i=0; i<4; ++i,cash/=100)
        r[0xe06+i] = r[0xe0a+i] = (cash/10%10)*16 + cash%10;
    r[0x33c] = 0;
    driver(m,mods,pads);
}

static int rotate(JSV10_2Machine *m, RnrMods *mods, unsigned phase) {
    uint8_t *r = m->wram;
    if (!r[0x33c] && r[0xbff] == 2) {
        r[0x33c] = 1;
        return 1;
    }
    rnr_menu_rotate(&mods->menus,m,phase);
    if (mods->menus.turn) return 1;
    r[0x33c] = 0;
    return 0;
}

static void wallet(uint8_t *r) {
    memcpy(r+0x13bb,r+0xe06+4*r[0x33c],4);
}

static void dealer(JSV10_2Machine *m, RnrMods *mods, unsigned mandatory, const uint16_t *pads) {
    uint8_t *r = m->wram;
    unsigned slot = r[0x33c], planet = r[0x299];
    r[0x355] = SHOP_DEALER;
    r[0x35f] = 15;
    r[0x298] = r[0x13b8] = mandatory;
    wallet(r);
    r[0x2c8] = mandatory && slot && r[0x2a0] == 3 ? 2 : 1;
    for (unsigned i=0; i<3; ++i) {
        unsigned model = RNR_BUS_DATA(m->rom,0x929c + 6*i + planet);
        r[0xdf2+i] = model;
        r[0xe2d+i] = r[0x2a2+slot];
        if (!mandatory && model == r[0x2a0+slot]) r[0x2c8] = i;
    }
    if (!mandatory && r[0x2a0+slot] == RNR_HATCH) {
        r[0x2c8] = 2;
        rnr_dealer_move(r,m->rom,0);
    }
    rnr_shop_transition(m,mods,1,pads[0],pads[1]);
}

static void garage(JSV10_2Machine *m, RnrMods *mods, unsigned cursor, const uint16_t *pads) {
    uint8_t *r = m->wram;
    unsigned slot = r[0x33c], planet = r[0x299];
    if (mods->menus.count > 2) mods->menus.phase = 3;
    r[0x355] = SHOP_GARAGE;
    r[0x35f] = 15;
    r[0x13b8] = cursor;
    r[0x298] = 0;
    r[0x2aa] = r[0x2a8+slot];
    r[0x2ab] = RNR_BUS_DATA(m->rom,0xaf0c + 6*(r[0xbff]-1) + planet);
    wallet(r);
    rnr_shop_inventory(m);
    r[0xdf2] = r[0xdf3] = r[0xdf5] = r[0x2a0+slot];
    r[0xe2d] = r[0xe2e] = r[0xe30] = r[0x2a2+slot];
    r[0xdf4] = RNR_BUS_DATA(m->rom,0xb64e + planet);
    r[0xe2f] = 8;
    rnr_garage_layout(m,mods);
    rnr_shop_transition(m,mods,1,pads[0],pads[1]);
}

static void review(JSV10_2Machine *m, RnrMods *mods, int manual) {
    m->wram[0x355] = manual ? 16 : 14;
    m->wram[0x35f] = 15;
    rnr_review_transition(m,mods,1);
}

static void hall(JSV10_2Machine *m, RnrMods *mods) {
    m->wram[0x299] = RNR_PLANETS;
    rnr_review_transition(m,mods,4);
}

static void solo(uint8_t *r, int second) {
    if (second) {
        static const uint16_t fields[] = {0x29c,0x212,0x2a0,0x2a2,0xdf6,0xdfa,0xdfe,0xe02,
            0xe33,0xe37,0xe3b,0xe6f,0xe73,0xe77,0xe7b,0xe7f,0xe83,0xe87,0xe8b};
        for (unsigned i=0; i<sizeof fields/sizeof *fields; ++i)
            r[fields[i]] = r[fields[i]+1];
        memcpy(r+0xe06,r+0xe0a,4);
        memcpy(r+0x2ac,r+0x2ae,2);
    }
    r[0x33b] = second;
    r[0x33c] = 0;
    r[0xbff] = 1;
}

static int leave_review(JSV10_2Machine *m, RnrMods *mods, const uint16_t *pads) {
    uint8_t *r = m->wram;
    RnrReview v = *rnr_review();
    rnr_review_restore(NULL);
    if (!v.promote && v.mode == 16) {
        garage(m,mods,2,pads);
        return 1;
    }
    int final = v.promote && !v.tour && rnr_results_final(r[0x299],r[0x29a],r[0x336]);
    /* Read standings before advancing or clearing any player's score.
       The launch has already finished, including early garage travel. */
    int spin = v.promote && !r[0x29a] &&
               rnr_wheel_open(wheel(r),m,mods,pads,1,final ? WHEEL_HALL : WHEEL_GARAGE);
    if (final) {
        unsigned best = rnr_results_leader(v.points,v.humans);
        r[0x26f] = best == 1 && mods->menus.turn ? mods->menus.bank[0][0] : r[0x29c+best];
        if (!spin) hall(m,mods);
        return 1;
    }
    if (v.promote && v.humans == 2 && (v.qualified == 1 || v.qualified == 2))
        solo(r,v.qualified == 2);
    if (v.promote && !rnr_results_advance(r,rnr_flow_single(r))) return 0;
    r[0x29b] = r[0x2a8] = r[0x2a9] = 0;
    mods->menus.bank[0][23] = 0;
    mods->points[0] = mods->points[1] = 0;
    if (r[0xbff] == 2) ++mods->division_resets;
    if (!spin) garage(m,mods,0,pads);
    return 1;
}

/* A demo is re-derived from immutable controller runs at the race tick.
   No presentation cursor is shared across restores or browser workers. */
static uint16_t demo_pad(const uint8_t *store, unsigned tick) {
    static uint8_t runs[512];
    static unsigned length;
    if (!length) length = rnr_resource(store,0x92,runs,sizeof runs);
    if (length < 8) return 0;
    /* The recording counts motion updates. The light stays red for
       48 updates, each spanning three display frames. */
    tick = tick < 144 ? 0 : (tick-144)/3;
    for (unsigned i=rnr_resource_word(runs); i+4<=length; i+=4) {
        unsigned mask = rnr_resource_word(runs+i), time = rnr_resource_word(runs+i+2);
        if (tick < time) return mask;
        tick -= time;
    }
    return 0;
}

static int start_grid(JSV10_2Machine *m, RnrMods *mods, const uint8_t *profiles, Flow *f) {
    f->grid = 0;
    f->voice.enabled = 0;
    f->song = f->song == 7 ? 3 : f->song+1;
    /* Issue the start before capturing the handshake in the race slot. */
    if (!rnr_sound_install(m->rom,f->song,0) ||
        !rnr_menu_command(m,m->wram[0x334] ? 0 : 2,1)) return 0;
    return rnr_grid12(m,mods,profiles,f->scene == FLOW_VERSUS,f->scene == FLOW_DEMO);
}

static int race(JSV10_2Machine *m, RnrMods *mods, Flow *f, uint16_t *pads) {
    uint8_t *r = m->wram;
    const RnrRace *live = rnr_running_race();
    if (f->scene == FLOW_DEMO) {
        if ((pads[0] | pads[1]) & 0xd0c0 || live->tick >= 144+3*446 || live->phase == RACE_PODIUM) {
            r[0x1a60] = rnr_running()->sound_phase;
            rnr_race_reset();
            title(r);
            f->scene = FLOW_TITLE;
            return rnr_menu_tick(m,0);
        }
        pads[0] = demo_pad(m->rom,live->tick);
    }
    if (live->phase != RACE_PODIUM) return rnr_race_advance(m,pads);
    if (f->scene == FLOW_CAREER)
        rnr_wheel_finish(&f->wheel,live->humans,live->random);
    if (!rnr_race_close(m,mods)) return 0;
    /* Once the podium owns the scene it exposes both lookup directions.
       The running projection used 0xefd for car -> rank up to the fade. */
    memcpy(r+0xc39,r+0xefd,4);
    if (!rnr_invert_standings(r+0xc39,r+0xefd)) return 0;
    r[0x355] = 18;
    r[0x356] = 6;
    r[0x35f] = 15;
    if (f->scene == FLOW_VERSUS) rnr_versus_begin(m,mods,1);
    else rnr_podium_transition(m,mods,1);
    return rnr_menu_tick(m,0);
}

static int leave_shop(JSV10_2Machine *m, RnrMods *mods, Flow *f, const uint16_t *pads) {
    uint8_t *r = m->wram;
    unsigned mode = rnr_shop()->mode, cursor = rnr_shop()->cursor;
    rnr_shop_reset();
    if (mode == SHOP_DEALER && f->mandatory) {
        if (rotate(m,mods,2)) dealer(m,mods,1,pads);
        else {
            f->mandatory = 0;
            garage(m,mods,0,pads);
        }
    } else if (mode != SHOP_GARAGE) {
        garage(m,mods,mode == SHOP_PARTS ? 1 : 3,pads);
    } else if (cursor == 1) {
        r[0x355] = SHOP_PARTS;
        r[0x35f] = 15;
        r[0x13b8] = 0;
        rnr_shop_transition(m,mods,1,pads[0],pads[1]);
    } else if (cursor == 2) review(m,mods,1);
    else if (cursor == 3) dealer(m,mods,0,pads);
    else if (rotate(m,mods,3)) garage(m,mods,0,pads);
    else {
        /* Let the session commit the last loaned profile and prepare any
           late-join drivers before the grid reads its immutable inputs. */
        r[0x355] = 0;
        if (r[0xbff] == 2) ++mods->race_requests;
        f->grid = 1;
        return rnr_menu_command(m,1,1);
    }
    return rnr_menu_tick(m,0);
}

static int career(JSV10_2Machine *m, RnrMods *mods, Flow *f, uint16_t *pads) {
    uint8_t *r = m->wram;
    uint16_t a = pads[0], b = pads[1];
    if (f->wheel.spin.phase) {
        unsigned sound = 0;
        int next = rnr_wheel_tick(&f->wheel,r,mods,pads,&sound);
        if (next < 0) return 0;
        if (f->wheel.spin.phase == WHEEL_WON && !f->wheel.spin.frame)
            rnr_callouts_wheel(&f->voice,m,mods,f->wheel.spin.player,1);
        if (next == WHEEL_GARAGE) {
            /* Resume a borrowed garage port with its owner's real input. */
            if (mods->menus.turn) pads[1] = pads[mods->menus.turn];
            garage(m,mods,0,pads);
        }
        if (next == WHEEL_REVIEW) review(m,mods,0);
        if (next == WHEEL_HALL) hall(m,mods);
        return rnr_menu_tick(m,sound);
    }
    if (r[0x355] == 8) {
        int action = rnr_password_input(m,a,b);
        if (action > 0) return rnr_menu_tick(m,action-1);
        r[0x356] = 4;
        r[0x33c] = 0;
        if (action == -2) hall(m,mods);
        else if (action == -1) {
            begin_schedule(r,f);
            garage(m,mods,0,pads);
        }
        else return 0;
    } else if (rnr_driver_menu()) {
        int action = rnr_driver_input(m,mods,&a,&b);
        if (action) return rnr_driver_advance(m,action);
        if (r[0x35f] == 15) {
            unsigned slot = r[0x33c], id = r[0x2b0];
            r[0x29c+slot] = id;
            r[0x20c+slot] = r[0x212+slot] = rnr_voice(m,id);
            rnr_callouts_init(&f->voice,m,mods);
            f->voice.word = f->voice.name[slot];
        }
        if (r[0x35f]) --r[0x35f];
        else {
            rnr_driver_reset();
            if (rotate(m,mods,1)) driver(m,mods,pads);
            else {
                f->mandatory = 1;
                dealer(m,mods,1,pads);
            }
        }
    } else if (rnr_shop()) {
        int action = rnr_shop_input(m,mods,&a,&b);
        if (action) return rnr_shop_advance(m,action);
        if (!r[0x35f]) return leave_shop(m,mods,f,pads);
        --r[0x35f];
        if (r[0x355] == SHOP_DEALER) return rnr_dealer_tick(m,1);
    } else if (rnr_podium()) {
        if (rnr_podium_input(m,mods,&a,&b)) return rnr_podium_advance(m);
        if (r[0x35f]) --r[0x35f];
        else {
            rnr_podium_restore(NULL);
            if (!rnr_results_pay(r,rnr_session_rules())) return 0;
            if (mods->series_busy) {
                if (mods->circuit == RNR_SERIES_MODE && rnr_series_race(0))
                    mods->series_round = (uint8_t)rnr_series_index(mods->series_round+1u);
                mods->series_busy = 0;
            }
            int next = rnr_results_next(r);
            if (next < 0) return 0;
            if (!rnr_wheel_open(&f->wheel,m,mods,pads,0,next ? WHEEL_GARAGE : WHEEL_REVIEW)) {
                if (next) garage(m,mods,0,pads);
                else review(m,mods,0);
            }
        }
    } else if (rnr_review()) {
        int action = rnr_review_input(m,mods,&a,&b);
        if (action) return rnr_review_advance(m,action);
        if (!leave_review(m,mods,pads)) return 0;
    } else return 0;
    /* Both the podium and launch can open the wheel. Already-active
       spins and restored frames go through the branch at the top. */
    if (f->wheel.spin.phase == WHEEL_READY)
        rnr_callouts_wheel(&f->voice,m,mods,f->wheel.spin.player,0);
    return rnr_menu_tick(m,0);
}

int rnr_flow_tick(JSV10_2Machine *m, RnrMods *mods, const uint8_t profiles[4], uint16_t pads[4]) {
    uint8_t *r = m->wram;
    /* The machine allocates WRAM aligned, and this record begins on a
       page boundary. Full saves serialize its values, never pointers. */
    Flow *f = (Flow *)(void *)(r+FLOW_OFFSET);
    if (!m->frame_sequence) {
        *f = (Flow){.magic={'R','N','R',12},.scene=FLOW_INTRO,.song=6};
        r[0x1aed] = 1; /* $80:F8F9, the first countdown toggles to Green Flag. */
        r[0x1aee] = 0;
        title(r);
        r[0x355] = r[0x35f] = 0;
    }
    if (f->scene == FLOW_INTRO) {
        if (m->frame_sequence < 1045) {
            /* One display interval spans two fields at the title cut. */
            if (m->frame_sequence == 775) ++m->frame_sequence;
            if (m->frame_sequence == 1044) title(r);
            return rnr_sound_intro(m,m->frame_sequence+1);
        }
        f->scene = FLOW_TITLE;
    }
    if (rnr_running()) return race(m,mods,f,pads);
    if (f->grid) return start_grid(m,mods,profiles,f);
    if (f->scene == FLOW_TITLE) {
        const RnrOpening *menu = rnr_opening();
        if (!menu || !menu->leaving || r[0x35f]) {
            int action = rnr_opening_input(m,pads,pads+1);
            return action && rnr_menu_tick(m,action-1);
        }
        rnr_opening_restore(NULL);
        if (r[0xf0e]) {
            f->scene = FLOW_DEMO;
            f->grid = 1;
            return rnr_menu_command(m,1,1);
        }
        if (r[0x31c]) {
            f->scene = FLOW_VERSUS;
            rnr_versus_begin(m,mods,0);
        } else {
            f->scene = FLOW_CAREER;
            if (r[0x31b]) {
                begin_schedule(r,f);
                new_career(m,mods,pads);
            } else rnr_password_enter(r);
        }
        return rnr_menu_tick(m,0);
    }
    if (f->scene == FLOW_VERSUS) {
        int action = rnr_versus_input(m,mods,pads[0],pads[1]);
        if (action > 0) return rnr_versus_advance(m,action);
        if (action == RNR_VS_GRID) {
            f->grid = 1;
            return rnr_menu_command(m,1,1);
        }
        if (action != RNR_VS_TITLE) return 0;
        title(r);
        f->scene = FLOW_TITLE;
        return rnr_menu_tick(m,0);
    }
    return career(m,mods,f,pads);
}
