#include "rnr_wheel.h"
#include "rnr_career.h"
#include "rnr_podium.h"
#include "rnr_prizes.h"
#include "rnr_session.h"
#include "rnr_tour.h"
#include <emscripten/emscripten.h>
#include <stddef.h>
#include <string.h>

enum { GAP=8, WAIT=300, SPIN=162, HOLD=150, CONFIRM=0x8000 };
_Static_assert(sizeof(RnrSpin)==20 && offsetof(RnrSpin,prizes)==11, "Check browser prize view");
static int legacy_prizes;

EMSCRIPTEN_KEEPALIVE void rnr_legacy_prizes(int value) { legacy_prizes = !!value; }

int rnr_wheel_valid(const RnrWheel *w, const uint8_t *r) {
    const RnrSpin *s = &w->spin;
    if (w->used & ~63u) return 0;
    for (unsigned i=0; i<4; ++i) if (w->nitro[i] > 3) return 0;
    if (!s->phase) return !w->next && r[0x355] != WHEEL_SCREEN;
    if (r[0x355] != WHEEL_SCREEN || r[0x31c] || r[0xbff] != 2 ||
        w->next < WHEEL_GARAGE || w->next > WHEEL_HALL || !w->used || !w->seed ||
        s->player >= 4 || s->leader >= 4 ||
        s->count < 3 || s->count > 5 || s->winner >= s->count ||
        s->travel > 1 || (!s->travel && s->gap < GAP) || s->nitro_slot > 3 || s->weapons > 3 ||
        s->phase > WHEEL_WON || s->frame >= (s->phase == WHEEL_READY ? WAIT :
                                            s->phase == WHEEL_SPIN ? SPIN : HOLD)) return 0;
    unsigned seen = 0;
    for (unsigned i=0; i<s->count; ++i) {
        unsigned id = s->prizes[i];
        if (id >= RNR_PRIZE_COUNT || (seen & (1u << id))) return 0;
        if (id == RNR_PRIZE_STEAL && (!s->cash || s->leader == s->player)) return 0;
        seen |= 1u << id;
    }
    return 1;
}

/* Official standings include retirements. Use the completed simulation's
   random state so that a replay never depends on the browser clock. */
void rnr_wheel_finish(RnrWheel *w, unsigned humans, uint32_t random) {
    if (legacy_prizes) return;
    w->seed = humans >= 3 ? (random ? random : 1) : 0;
}

static int ahead(const uint8_t *r, const uint8_t points[4], unsigned a, unsigned b) {
    const RnrTour *t = &rnr_tour_state;
    if (t->mode && t->drivers[a].wins != t->drivers[b].wins &&
        (t->mode == RNR_WIN_CHASE || points[a] == points[b]))
        return t->drivers[a].wins > t->drivers[b].wins;
    if (points[a] != points[b]) return points[a] > points[b];
    return r[0xc39+a] < r[0xc39+b];
}

/* World scores reset on travel. Stealing uses the cumulative human
   championship, including the race that just paid out. */
static unsigned career_total(const uint8_t *r, const RnrMenus *u, unsigned seat) {
    if (seat >= 2) return rnr_session_career()->drivers[seat-2].total;
    const uint8_t *p = seat && u->turn ? u->bank[0]+24 : r+0x2ac+2*seat;
    return (p[0]&15) + 10*(p[0]>>4) + 100*(p[1]&15) + 1000*(p[1]>>4);
}

int rnr_wheel_open(RnrWheel *w, JSV10_2Machine *m, const RnrMods *mods,
                   const uint16_t *pads, int travel, unsigned next) {
    uint8_t *r = m->wram, points[4];
    unsigned planet = r[0x299];
    if (legacy_prizes || !w->seed || planet >= 6 || (w->used & (1u<<planet)) ||
        r[0xbff] != 2 || mods->seats < 3 || mods->seats > 4) return 0;
    const RnrTour *t = &rnr_tour_state;
    if (t->mode) {
        if (!t->leader || t->leader > 4 ||
            (t->mode == RNR_POINTS_CUP ? t->races : t->drivers[t->leader-1].wins) >= t->target)
            return 0;
        for (unsigned i=0; i<4; ++i) points[i] = (uint8_t)t->drivers[i].points;
    } else rnr_podium_scores(points,r,&mods->menus,mods->points,mods->seats);
    unsigned first=0, last=0;
    for (unsigned i=1; i<mods->seats; ++i) {
        if (ahead(r,points,i,first)) first = i;
        if (ahead(r,points,last,i)) last = i;
    }
    int gap = (int)points[first]-points[last];
    if (first == last || (!travel && gap < GAP)) return 0;
    unsigned leader = first;
    if (!t->mode) {
        unsigned best = career_total(r,&mods->menus,leader);
        for (unsigned i=0; i<mods->seats; ++i) {
            unsigned total = career_total(r,&mods->menus,i);
            if (total > best || (total == best && ahead(r,points,i,leader))) {
                leader = i;
                best = total;
            }
        }
    }
    RnrSpin s = {.phase=WHEEL_READY,.player=last,.leader=leader,.travel=travel,
                 .gap=gap > 0 ? gap : 0};
    s.count = rnr_prize_choices(r,mods,last,leader,s.prizes,&s.cash);
    if (s.count < 3) return 0;
    s.weapons = rnr_prize_weapons(r,mods,last);
    s.nitro_slot = rnr_prize_nitro_slot(r,mods,last);
    w->spin = s;
    w->next = next;
    w->held = pads[last];
    w->used |= 1u<<planet;
    r[0x355] = WHEEL_SCREEN;
    r[0x35f] = 0;
    return 1;
}

/* All seats see one spin. Ignore held confirms carried over from the
   podium. If the owner is idle or disconnected the game still proceeds. */
int rnr_wheel_tick(RnrWheel *w, uint8_t *r, RnrMods *mods, const uint16_t *pads, unsigned *sound) {
    RnrSpin *s = &w->spin;
    unsigned pad = pads[s->player], tap = pad & ~w->held & CONFIRM;
    w->held = pad;
    if (s->phase == WHEEL_READY) {
        if (++s->frame < WAIT && !tap) return 0;
        uint32_t x = w->seed ^ (s->frame * UINT32_C(0x9e3779b9));
        x ^= x << 13;
        x ^= x >> 17;
        x ^= x << 5;
        s->winner = x % s->count;
        s->phase = WHEEL_SPIN;
        s->frame = 0;
        *sound = 4;
    } else if (s->phase == WHEEL_SPIN) {
        if (++s->frame < SPIN) {
            /* Reuse the menu cursor and pickup cues. */
            if (!(s->frame % (s->frame < 72 ? 6 : s->frame < 120 ? 12 : 24))) *sound = 1;
            return 0;
        }
        unsigned id = s->prizes[s->winner];
        if (!rnr_prize_award(r,mods,s->player,s->leader,id)) return -1;
        if (id == RNR_PRIZE_NITRO) w->nitro[s->player] = 1+s->nitro_slot;
        *sound = 28;
        s->phase = WHEEL_WON;
        s->frame = 0;
    } else if (++s->frame >= HOLD || (tap && s->frame > 45)) {
        unsigned next = w->next;
        memset(s,0,sizeof *s);
        w->next = w->held = 0;
        *sound = 2;
        return (int)next;
    }
    return 0;
}
