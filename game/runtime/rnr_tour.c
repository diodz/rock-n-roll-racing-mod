#include "rnr_tour.h"

RnrTour rnr_tour_state;
_Static_assert(sizeof(RnrTour) == 28 * 4, "tour standings view");
enum { STREAK_PRIZE = 5000 };

int rnr_tour_start(unsigned mode, unsigned target) {
    if (mode > RNR_WIN_CHASE || target > RNR_TOUR_LIMIT || !mode != !target) return 0;
    rnr_tour_state = (RnrTour){.mode = mode, .target = target};
    return 1;
}

/* Each race produces exactly one win and seven points. With four entrants
   the last possible Win Chase round is 4*(target-1)+1. */
int rnr_tour_valid(const RnrTour *v, unsigned heroes, int champion) {
    if (!v || !v->mode || v->mode != rnr_tour_state.mode || v->target != rnr_tour_state.target ||
        v->phase > RNR_TOUR_PODIUM || v->leader > 4 || v->winner > 4 || v->humans > 4 ||
        v->reserved || (!v->humans && (v->races || v->phase)) ||
        v->races > (v->mode == RNR_POINTS_CUP ? v->target : 4*v->target-3) ||
        (!v->races && v->phase == RNR_TOUR_PODIUM) || !v->leader != !v->races) return 0;
    unsigned points = 0, wins = 0, best = 0;
    for (unsigned i = 0; i < 4; ++i) {
        const RnrStanding *d = &v->drivers[i];
        if (d->hero >= heroes || d->points > 4*v->races || d->wins > v->races ||
            d->points < 4*d->wins || d->streak > v->races ||
            d->bonus % STREAK_PRIZE || d->bonus > STREAK_PRIZE*v->races) return 0;
        points += d->points;
        wins += d->wins;
        if (d->wins > best) best = d->wins;
    }
    if (points != 7*v->races || wins != v->races) return 0;
    unsigned progress = v->mode == RNR_POINTS_CUP ? v->races : best;
    if (progress > v->target) return 0;
    if (progress != v->target || v->phase == RNR_TOUR_PODIUM)
        return !v->winner && champion < 0;
    return v->phase == RNR_TOUR_WAIT && v->winner && v->winner == v->leader &&
           champion == (int)v->drivers[v->winner-1].hero;
}

static void credit(uint8_t *wallet, unsigned dollars) {
    for (unsigned i = 0; i < 4; ++i) {
        dollars += (wallet[i] >> 4)*10u + (wallet[i] & 15u);
        wallet[i] = (uint8_t)(((dollars/10u % 10u) << 4) | (dollars % 10u));
        dollars /= 100u;
    }
}

static int ahead(unsigned mode, const RnrStanding *a, const RnrStanding *b,
                 unsigned rank_a, unsigned rank_b) {
    if (mode == RNR_WIN_CHASE && a->wins != b->wins) return a->wins > b->wins;
    if (a->points != b->points) return a->points > b->points;
    if (a->wins != b->wins) return a->wins > b->wins;
    return rank_a < rank_b;
}

int rnr_tour_score(RnrTour *t, RnrCareer *c, uint8_t *ram, unsigned retired) {
    static const uint8_t points[] = {4,2,1,0};
    if (!t->mode || t->phase != RNR_TOUR_GRID || !rnr_career_podium(ram)) return 0;
    const uint8_t *rank = ram + 0xc39;
    unsigned best = 0;
    for (unsigned i = 0; i < 4; ++i) {
        RnrStanding *d = &t->drivers[i];
        d->points += points[rank[i]];
        /* Retirements retain official points but cannot extend a streak.
           The two controller ports report quits through the menu adapter. */
        int quit = i < t->humans && (i < 2 ? ram[0xe1c+i] : (retired >> i) & 1u);
        d->wins += rank[i] == 0;
        d->streak = rank[i] < 3 && !quit ? d->streak+1 : 0;
        if (d->streak >= 2 && i < t->humans) {
            d->bonus += STREAK_PRIZE;
            if (i < 2) credit(ram + 0xe06 + 4*i, STREAK_PRIZE);
            else {
                RnrCareerDriver *extra = &c->drivers[i-2];
                extra->cash += STREAK_PRIZE;
                extra->bonus += STREAK_PRIZE;
                extra->last_bonus += STREAK_PRIZE;
            }
        }
        if (ahead(t->mode, d, &t->drivers[best], rank[i], rank[best])) best = i;
    }
    ++t->races;
    t->leader = best+1;
    t->phase = RNR_TOUR_PODIUM;
    return 1;
}

/* The native wallets receive ordinary race prizes when leaving the
   podium. Don't stop the game before both wallets have been credited. */
void rnr_tour_finish(RnrTour *t, RnrCareer *c) {
    if (t->phase != RNR_TOUR_PODIUM) return;
    const RnrStanding *leader = &t->drivers[t->leader-1];
    if ((t->mode == RNR_POINTS_CUP ? t->races : leader->wins) == t->target) {
        t->winner = t->leader;
        c->champion = (int32_t)leader->hero;
    }
    t->phase = RNR_TOUR_WAIT;
}
