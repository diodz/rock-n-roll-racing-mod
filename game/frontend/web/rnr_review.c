#include <emscripten/emscripten.h>
#include <string.h>
#include "rnr_review.h"
#include "rnr_driver_menu.h"
#include "rnr_podium.h"
#include "rnr_race_host.h"
#include "rnr_results.h"
#include "rnr_roster.h"
#include "rnr_tour.h"

/* Division B -> A -> next planet. Automatic notices have a five-second
   timeout. A decision to leave a teammate behind never times out. */
enum { OPEN = 1, LEAVING, LAUNCH, CHAMPION, FADE, AUTO = 14, MANUAL = 16,
       HALL = 34, TIMEOUT = 300, LAST_FRAME = 615 };
static RnrReview menu;
static int enabled;
_Static_assert(sizeof(RnrReview) == 28 && sizeof(RnrReview) <= sizeof(RnrRunning),
               "Review must fit the shared session trailer");

EMSCRIPTEN_KEEPALIVE int rnr_native_review(int value) {
    return enabled = value && rnr_race_slots();
}
EMSCRIPTEN_KEEPALIVE int rnr_review_active(void) { return menu.state == OPEN; }
EMSCRIPTEN_KEEPALIVE int rnr_launch_active(void) { return menu.state == LAUNCH; }
EMSCRIPTEN_KEEPALIVE int rnr_champion_active(void) { return menu.state == CHAMPION; }
const RnrReview *rnr_review(void) { return menu.state ? &menu : NULL; }
void rnr_review_restore(const RnrReview *saved) {
    if (saved) menu = *saved;
    else memset(&menu,0,sizeof menu);
}

static int eligible(const uint8_t *r) {
    return (r[0x355] == AUTO || r[0x355] == MANUAL) && rnr_roster_career(r) &&
           r[0x33c] < 2 && r[0x299] < 6 && r[0x29a] <= 1 && r[0x336] < 3;
}

static int split(const RnrReview *v) {
    return v->humans == 2 && (v->qualified == 1 || v->qualified == 2);
}

static int early(const RnrReview *v) {
    /* On a solo P2 continuation the driver occupies car 0, on port 1. */
    unsigned car = v->humans == 1 ? 0 : v->owner;
    return !v->tour && (v->qualified & (1u << car));
}

static int repeat(const RnrReview *v, const uint8_t *r) {
    return !v->qualified || (v->tour && rnr_results_final(r[0x299],r[0x29a],r[0x336]));
}

static RnrReview start(const uint8_t *r, const RnrMods *mods, unsigned seats, unsigned tour) {
    unsigned owner = r[0x33b] ? 1 : mods->menus.turn ? mods->menus.turn : r[0x33c];
    RnrReview v = {.state=OPEN, .mode=r[0x355], .owner=owner, .player=owner,
                   .tour=tour, .page=r[0x355] == MANUAL ? REVIEW_MANUAL : REVIEW_OVERVIEW};
    v.humans = rnr_podium_scores(v.points,r,&mods->menus,mods->points,seats);
    v.qualified = rnr_results_qualified(v.points,v.humans,r[0x2ab],tour);
    return v;
}

int rnr_review_valid(const RnrReview *v, const uint8_t *r, const RnrMods *mods,
                     unsigned seats, unsigned tour, unsigned heroes, int champion) {
    if (v->owner >= 4 || v->player >= 4 || v->tour != tour || v->cursor > 1 ||
        v->ticks >= TIMEOUT || v->promote > 1 || v->reserved[0] || v->reserved[1]) return 0;
    if (v->state == CHAMPION) {
        const RnrReview hall = {.state=CHAMPION, .mode=HALL, .frame=v->frame};
        return !tour && !memcmp(v,&hall,sizeof hall) && rnr_roster_career(r) &&
               r[0x355] == HALL && r[0x299] == RNR_PLANETS && r[0x26f] < heroes &&
               v->frame <= 15 && r[0x35f] == v->frame &&
               champion == (v->frame == 15 ? (int)r[0x26f] : -1);
    }
    if (champion >= 0 || !rnr_roster_career(r)) return 0;
    if (v->state == FADE)
        return !r[0x355] && r[0x35f] <= 15 && (v->mode == MANUAL || v->mode == AUTO) &&
               v->humans >= 1 && v->humans <= 4 && v->page <= REVIEW_MANUAL && r[0x29a] <= 1;
    if (!eligible(r) || v->mode != r[0x355]) return 0;
    RnrReview initial = start(r,mods,seats,tour);
    if (v->humans != initial.humans || v->owner != initial.owner ||
        memcmp(v->points,initial.points,4) || v->qualified != initial.qualified) return 0;
    if (v->state == LAUNCH)
        return v->page == REVIEW_LAUNCH && v->promote && !r[0x29a] &&
               v->frame <= LAST_FRAME && v->ticks <= 15 && r[0x35f] == 15-v->ticks &&
               !v->cursor && v->player == v->owner &&
               (v->mode == AUTO ? !repeat(v,r) : early(v));
    if (v->state != OPEN || r[0x35f] != 15 || v->promote) return 0;
    if (v->page == REVIEW_SOLO)
        return split(v) && v->player == (v->qualified == 2) && !v->ticks &&
               (v->mode == AUTO || early(v));
    if (v->player != v->owner) return 0;
    if (v->mode == MANUAL) return v->page == REVIEW_MANUAL && !v->ticks;
    return !v->cursor && (v->page == REVIEW_OVERVIEW ||
           v->page == (repeat(v,r) ? REVIEW_REPEAT : REVIEW_ADVANCE));
}

unsigned rnr_review_message(const RnrReview *v, const uint8_t *r) {
    switch (v->page) {
    case REVIEW_OVERVIEW: return 0x52;
    case REVIEW_REPEAT: return 0x45;
    case REVIEW_SOLO: return 0x51;
    case REVIEW_MANUAL:
        if (!v->cursor) return 0x44;
        if (!early(v)) return 0x42;
        /* fall through */
    case REVIEW_LAUNCH:
    case REVIEW_ADVANCE: return 0x40 + r[0x29a];
    default: return 0x42;
    }
}

/* Only acquire a fresh fade-in. Restoring an older save partway through
   either dialog leaves that entire visit with its original owner. */
int rnr_review_entering(const uint8_t *r) {
    if (!enabled || menu.state) return 0;
    if (r[0x35f] == 14 && eligible(r)) return OPEN;
    if (!rnr_tour_state.mode && r[0x299] < RNR_PLANETS && r[0x26f] < 128 &&
        rnr_roster_career(r)) return CHAMPION;
    return 0;
}

void rnr_review_transition(JSV10_2Machine *m, const RnrMods *mods, int entering) {
    uint8_t *r = m->wram;
    if (menu.state == FADE && (!r[0x35f] || r[0x355])) rnr_review_restore(NULL);
    if (entering == OPEN && r[0x35f] == 15 && eligible(r) && mods->menus.turn < 4)
        menu = start(r,mods,mods->seats,rnr_tour_state.mode);
    if (entering == CHAMPION && r[0x299] == RNR_PLANETS && r[0x26f] < rnr_roster_size(mods)) {
        /* The winner and music are committed. Build the Hall directly
           instead of loading a second, incompatible trophy animation. */
        unsigned id = r[0x26f];
        menu = (RnrReview){.state=CHAMPION, .mode=HALL};
        r[0x355] = HALL;
        r[0x35f] = 0;
        uint8_t *obj = r+0x13fa;
        obj[0] = id < RNR_HEROES ? 24 : 8;
        obj[1] = id < RNR_HEROES ? 60 : 44;
        obj[2] = id < RNR_HEROES ? (id/2)*128 + (id&1)*8 : 0;
        obj[3] = id < RNR_HEROES ? 0x30 + 2*id : 0x30;
    }
}

void rnr_review_latch(const uint16_t held[4]) {
    if (menu.state == OPEN || menu.state == LAUNCH) memcpy(menu.held,held,sizeof menu.held);
}

static void choose(unsigned page) {
    menu.page = page;
    menu.player = page == REVIEW_SOLO ? menu.qualified == 2 : menu.owner;
    menu.cursor = page == REVIEW_SOLO; /* default No */
    menu.ticks = menu.frame = 0;
}

static int leave(JSV10_2Machine *m, int promote, uint16_t *a, uint16_t *b) {
    menu.promote = promote;
    if (menu.state == OPEN && promote && !m->wram[0x29a]) {
        choose(REVIEW_LAUNCH);
        menu.state = LAUNCH;
        return 1;
    }
    menu.state = LEAVING;
    menu.ticks = 0;
    *a = *b = 0;
    memset(m->wram+0x33d,0,4);
    return 0;
}

/* Return zero for compatibility work, otherwise 1 + the menu sound. */
int rnr_review_input(JSV10_2Machine *m, RnrMods *mods, uint16_t *a, uint16_t *b) {
    if (!menu.state) return 0;
    if (menu.state == FADE) { *a = *b = 0; return 0; }
    if (menu.state == LEAVING) return leave(m,menu.promote,a,b);
    if (menu.state == CHAMPION) {
        if (menu.frame < 15) {
            m->wram[0x35f] = ++menu.frame;
            if (menu.frame == 15) ++mods->trophy_requests;
        }
        return 1;
    }
    const uint16_t pad[] = {*a,*b,mods->pad[0],mods->pad[1]};
    unsigned tap = 0;
    for (unsigned i = 0; i < menu.humans; ++i) {
        unsigned port = m->wram[0x33b] ? 1 : i;
        tap |= pad[port] & ~menu.held[port];
    }
    if (menu.state == LAUNCH) {
        if (menu.ticks == 15) return leave(m,1,a,b);
        if (menu.ticks || menu.frame == LAST_FRAME || (menu.frame >= 30 && (tap & 0x1000)))
            m->wram[0x35f] = 15 - ++menu.ticks;
        else ++menu.frame;
        return 1;
    }
    ++menu.frame;
    if (menu.page == REVIEW_MANUAL || menu.page == REVIEW_SOLO) {
        unsigned port = menu.player;
        tap = pad[port] & ~menu.held[port];
        if (tap & 0x300) {
            menu.cursor ^= 1;
            return 2;
        }
        if (!(tap & 0xd0c0)) return 1;
        if (menu.page == REVIEW_MANUAL) {
            if (!menu.cursor) return leave(m,0,a,b);
            if (!early(&menu)) return 4;
            if (!split(&menu)) return leave(m,1,a,b);
            choose(REVIEW_SOLO);
        } else if (menu.mode == MANUAL) {
            if (!menu.cursor) return leave(m,1,a,b);
            choose(REVIEW_MANUAL);
            return 2;
        } else {
            if (menu.cursor) return leave(m,0,a,b);
            choose(REVIEW_ADVANCE);
        }
        return 1;
    }
    if (++menu.ticks < TIMEOUT && !(tap & 0xd0c0)) return 1;
    if (menu.page != REVIEW_OVERVIEW) return leave(m,menu.page == REVIEW_ADVANCE,a,b);
    choose(repeat(&menu,m->wram) ? REVIEW_REPEAT : split(&menu) ? REVIEW_SOLO : REVIEW_ADVANCE);
    return 1;
}

int rnr_review_advance(JSV10_2Machine *m, int action) {
    /* Dock doors, carrier, shutters and ignition use the same audio
       handshake as the shops. Stop a looping cue even on an early skip. */
    if (menu.state == LAUNCH) {
        if (menu.ticks == 1) return rnr_menu_command(m,menu.frame >= 373 ? 11 : 13,11);
        if (!menu.ticks) switch (menu.frame) {
        case 0: return rnr_menu_tick(m,31);
        case 63: return rnr_menu_tick(m,27);
        case 269: return rnr_menu_tick(m,31);
        case 270: return rnr_menu_command(m,13,11);
        case 373: return rnr_menu_tick(m,19);
        }
    }
    return rnr_menu_tick(m,action-1);
}

/* Keep the call stack and register widths of the surrounding garage.
   The native launch includes its own fade. Resume after the travel call. */
void rnr_review_step(JSV10_2Machine *m, RnrMods *mods) {
    JSCPU *cpu = &m->cpu;
    if (cpu->e || m->scheduler.nmi_pending || m->scheduler.nmi_signal ||
        (m->scheduler.irq_source && !(cpu->p & JS_P_I))) return;
    /* A loaned P2 profile is written back after the remaining turns.
       Clear only its division score when a teammate advances the team. */
    if (enabled && cpu->pc == 0xc96b && mods->menus.turn && rnr_roster_career(m->wram) &&
        (cpu->p & (JS_P_M|JS_P_X)) == (JS_P_M|JS_P_X)) mods->menus.bank[0][23] = 0;
    if (menu.state != LEAVING) return;
    if (menu.page == REVIEW_LAUNCH && cpu->pbr == 0x80 && cpu->pc == 0xa3f2) {
        /* The dock is already black. Keep the forced blank and return
           sequence that authorize the next scene's hardware writes. */
        cpu->pc = 0xa40f;
        rnr_review_restore(NULL);
        return;
    }
    if (menu.mode == AUTO && cpu->pc == 0xc92c) {
        cpu->pc = 0xc93d;
        return;
    }
    if (cpu->pc != (menu.mode == AUTO ? 0xc8aa : 0xc67d) ||
        (cpu->p & (JS_P_M|JS_P_X)) != (JS_P_M|JS_P_X)) return;
    uint8_t *r = m->wram;
    r[0x289] = r[0x298] = 0;
    r[0x13b8] = menu.mode == AUTO || menu.promote;
    if (menu.mode == AUTO) {
        r[0x2aa] = menu.promote ? 255 : 0;
        cpu->pc = menu.promote ? 0xc8ff : 0xc90a;
    } else cpu->pc = menu.promote ? 0xc6b0 : 0xc6b4;
    if (menu.page != REVIEW_LAUNCH) menu.state = FADE;
}
