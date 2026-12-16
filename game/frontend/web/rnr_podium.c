#include <emscripten/emscripten.h>
#include <string.h>
#include "rnr_podium.h"
#include "rnr_career.h"
#include "rnr_driver_menu.h"
#include "rnr_race_host.h"
#include "rnr_results.h"
#include "rnr_roster.h"
#include "rnr_session.h"
#include "rnr_tour.h"

/* Acquire a new visit only at its leading edge. A migrated save may
   still be inside the previous engine's animation or payout routine. */
enum { ARRIVING=1, OPEN, LEAVING, PAID, SETTLED=320 };
static RnrPodium menu;
static int enabled;
_Static_assert(sizeof(RnrPodium)%4 == 0 && sizeof(RnrPodium) <= sizeof(RnrRunning),
               "Results must fit the shared session trailer");

EMSCRIPTEN_KEEPALIVE int rnr_native_results(int value) {
    return enabled = value && rnr_race_slots();
}
int rnr_results_enabled(void) { return enabled; }
EMSCRIPTEN_KEEPALIVE int rnr_results_active(void) { return menu.state == OPEN; }
const RnrPodium *rnr_podium(void) { return menu.state ? &menu : NULL; }
void rnr_podium_restore(const RnrPodium *saved) {
    if (saved) menu = *saved;
    else memset(&menu,0,sizeof menu);
}

static unsigned players(const uint8_t *r, unsigned seats) {
    return r[0xbff] == 1 ? 1 : seats > 2 ? seats : 2;
}

static unsigned retired(const uint8_t *r) {
    return (unsigned)!!r[0xe1c] | ((r[0xbff] == 2 && r[0xe1d]) << 1);
}

int rnr_podium_valid(const RnrPodium *v, const uint8_t *r, unsigned seats) {
    return v->state >= ARRIVING && v->state <= LEAVING && !v->reserved &&
           rnr_roster_career(r) && rnr_career_podium(r) && v->humans <= 4 &&
           v->humans == players(r,seats) && !(v->retired >> v->humans) &&
           (v->retired & 3) == retired(r) && v->frame <= SETTLED &&
           (v->state != OPEN || r[0x35f] == 15) && (v->state != ARRIVING || !v->frame) &&
           v->voice.enabled <= 1 && v->voice.phase < 4096 && v->voice.duck <= 1024;
}

int rnr_podium_entering(const uint8_t *r) {
    return enabled && !menu.state && r[0x355] != 18;
}

void rnr_podium_transition(const JSV10_2Machine *m, const RnrMods *mods, int entering) {
    const uint8_t *r = m->wram;
    if (entering && rnr_roster_career(r) && rnr_career_podium(r)) {
        menu.state = ARRIVING;
        menu.humans = players(r,mods->seats);
        menu.retired = retired(r) | rnr_session_retired();
        rnr_callouts_init(&menu.voice,m,mods);
    }
    if (menu.state == ARRIVING && r[0x35f] == 15) menu.state = OPEN;
    if (menu.state && r[0x355] != 18) rnr_podium_restore(NULL);
}

void rnr_podium_latch(const uint16_t held[4]) {
    if (menu.state == OPEN) memcpy(menu.held,held,sizeof menu.held);
}

int rnr_podium_input(JSV10_2Machine *m, const RnrMods *mods, uint16_t *a, uint16_t *b) {
    if (menu.state == OPEN) {
        const uint16_t pad[] = {*a,*b,mods->pad[0],mods->pad[1]};
        for (unsigned i = 0; i < menu.humans; ++i) {
            unsigned port = m->wram[0x33b] ? 1 : i;
            if (pad[port] & ~menu.held[port] & 0xd0c0) {
                menu.state = LEAVING;
                menu.frame = SETTLED;
                memset(m->wram+0x33d,0,4);
                break;
            }
        }
    }
    if (menu.state == LEAVING) *a = *b = 0;
    return menu.state == OPEN;
}

int rnr_podium_advance(JSV10_2Machine *m) {
    unsigned sound = 0;
    if (menu.frame < SETTLED) ++menu.frame;
    for (unsigned rank = 0; rank < 3; ++rank) {
        if (menu.frame == rnr_podium_start(rank)) {
            for (unsigned car = 0; car < 4; ++car)
                if (m->wram[0xc39+car] == rank) rnr_callouts_podium(&menu.voice,car,rank);
            sound = 4;
        } else if (menu.frame == rnr_podium_start(rank)+33+(rank != 0)) sound = 11;
    }
    return rnr_menu_tick(m,sound);
}

void rnr_podium_mix(int16_t *left, int16_t *right) {
    if (menu.state == OPEN) rnr_callouts_mix(&menu.voice,left,right);
}

/* A loaned P2 slot must never obscure the real second driver's score. */
unsigned rnr_podium_scores(uint8_t score[4], const uint8_t *r, const RnrMenus *u,
                           const uint8_t extra[2], unsigned seats) {
    score[0] = r[0x2a8];
    score[1] = u->turn ? u->bank[0][23] : r[0x2a9];
    memcpy(score+2,extra,2);
    return players(r,seats);
}

/* The old review branches remain reachable for migrated visits. */
static void review(JSV10_2Machine *m, const RnrMods *mods) {
    JSCPU *cpu = &m->cpu;
    uint8_t *r = m->wram;
    uint8_t score[4];
    unsigned n = rnr_podium_scores(score,r,&mods->menus,mods->points,mods->seats);
    int tour = rnr_tour_state.mode;
    int last = rnr_results_final(r[0x299],r[0x29a],r[0x336]);
    unsigned mask = rnr_results_qualified(score,n,r[0x2ab],tour);
    int pass;
    switch (cpu->pc) {
    case 0xc690: case 0xc6f5:
        pass = tour ? cpu->pc == 0xc6f5 && r[0x2aa] == 255 :
               (n > 2 && mask) || r[0x2aa] >= r[0x2ab];
        break;
    case 0xc8c8: case 0xc8d2:
        if (tour && last) { cpu->pc = 0xc90a; return; }
        pass = mask & 1;
        break;
    case 0xc99f: case 0xc94d: pass = mask & 1; break;
    case 0xc8da: case 0xc9a7: case 0xc95d: pass = mask & 2; break;
    case 0xc94f:
        /* P2 accepted a solo continuation. The profile transfer copies
           the equipment and wallet, but the transition then writes back
           the open garage balance. Keep it and cumulative points in sync. */
        memcpy(r+0x13bb,r+0xe0a,4);
        memcpy(r+0x2ac,r+0x2ae,2);
        return;
    case 0xc96b:
        if (rnr_results_advance(r)) cpu->pc = 0xc985;
        return;
    case 0xd863: {
        if (!last) { cpu->pc = 0xd8a3; return; }
        for (unsigned car = 2; car < n; ++car) {
            unsigned hero = r[0x29c+car];
            if (hero >= rnr_roster_size(mods) || r[0x20c+car] != rnr_voice(m,hero))
                score[car] = 0;
        }
        unsigned winner = rnr_results_leader(score,n);
        r[0x26f] = winner == 1 && mods->menus.turn ? mods->menus.bank[0][0] : r[0x29c+winner];
        cpu->pc = 0xd886;
        return;
    }
    default: return;
    }
    if (pass) cpu->p |= JS_P_C;
    else cpu->p &= (uint8_t)~JS_P_C;
}

int rnr_podium_step(JSV10_2Machine *m, const RnrMods *mods) {
    JSCPU *cpu = &m->cpu;
    if ((!enabled && !menu.state) || cpu->e || m->scheduler.nmi_pending || m->scheduler.nmi_signal ||
        (m->scheduler.irq_source && !(cpu->p & JS_P_I)) ||
        (cpu->p & (JS_P_M|JS_P_X)) != (JS_P_M|JS_P_X)) return 1;
    if (cpu->pbr == 0x80) {
        if (cpu->pc == 0x80c7 && menu.state == PAID) {
            int next = rnr_results_next(m->wram);
            if (next < 0) return 0;
            cpu->pc = next ? 0x80d3 : 0x80d4;
            rnr_podium_restore(NULL);
        }
        return 1;
    }
    switch (cpu->pc) {
    case 0xf955:
        if (menu.state == ARRIVING) cpu->pc = 0xf962;
        else if (menu.state == LEAVING) cpu->pc = 0xf976;
        break;
    case 0xf971:
        if (menu.state == LEAVING) cpu->pc = 0xf976;
        break;
    case 0xf992:
        if (menu.state == LEAVING) {
            if (!rnr_results_pay(m->wram,rnr_session_rules())) return 0;
            menu.state = PAID;
            cpu->pc = 0xf9a3;
        }
        break;
    default:
        if (enabled && cpu->pc >= 0xc690 && cpu->pc <= 0xd863 &&
            rnr_roster_career(m->wram)) review(m,mods);
    }
    return 1;
}
