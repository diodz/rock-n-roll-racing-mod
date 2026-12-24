#include "rnr_results.h"
#include "rnr_tour.h"
#include <stdio.h>
#include <string.h>

#define CHECK(cond) do { if (!(cond)) { \
    fprintf(stderr, "results line %d: %s\n", __LINE__, #cond); return 1; \
} } while (0)

static unsigned decimal(const uint8_t *p, unsigned n) {
    unsigned value = 0;
    while (n--) value = value * 100 + (p[n] >> 4) * 10u + (p[n] & 15);
    return value;
}

static int awards(void) {
    RnrCareerRules rules;
    rnr_career_rules(&rules, NULL, 15);
    /* The first two drivers cross decimal boundaries for both rewards.
       Start with $2,000 in each wallet, plus points from earlier rounds. */
    uint8_t r[0x1400] = {0};
    r[0xbff] = 2;
    r[0xc3a] = 1;
    r[0xc3b] = 2;
    r[0xc3c] = 3;
    r[0xe07] = r[0xe0b] = 0x20;
    r[0x2a8] = 8;
    r[0x2a9] = 9;
    r[0x2ac] = 0x98;
    r[0x2ae] = 0x09;
    CHECK(rnr_results_pay(r,&rules));
    CHECK(decimal(r+0xe06,4) == 12000 && decimal(r+0xe0a,4) == 9000);
    CHECK(decimal(r+0x13bb,4) == 9000);
    CHECK(r[0x2a8] == 12 && r[0x2a9] == 11);
    CHECK(decimal(r+0x2ac,2) == 102 && decimal(r+0x2ae,2) == 11);

    /* Edited payouts, including fourth place. A solo continuation uses
       the first wallet even if the driver is using the second gamepad. */
    rules.prizes[2] = 99000;
    rules.prizes[3] = 5000;
    r[0xc39] = 2;
    r[0xc3a] = 3;
    r[0xc3b] = 0;
    r[0xc3c] = 1;
    CHECK(rnr_results_pay(r,&rules));
    CHECK(decimal(r+0xe06,4) == 111000 && decimal(r+0xe0a,4) == 14000);
    CHECK(r[0x2a8] == 13 && r[0x2a9] == 11);
    r[0xbff] = r[0x33b] = 1;
    CHECK(rnr_results_pay(r,&rules));
    CHECK(decimal(r+0xe06,4) == 210000 && decimal(r+0xe0a,4) == 14000);
    CHECK(r[0x2a8] == 14 && r[0x2a9] == 11);

    /* Never credit the first seat if the second record is corrupt. */
    r[0xbff] = 2;
    r[0x33b] = 0;
    uint8_t prior[sizeof r];
    static const unsigned fields[] = {0xc3c,0xc39,0xe0c,0x2af,0x31c,0xbff,0x2a8};
    static const uint8_t values[] = {2,4,0x1f,0xf1,1,3,56};
    for (unsigned i = 0; i < sizeof values; ++i) {
        uint8_t old = r[fields[i]];
        r[fields[i]] = values[i];
        memcpy(prior,r,sizeof r);
        CHECK(!rnr_results_pay(r,&rules));
        CHECK(!memcmp(r,prior,sizeof r));
        r[fields[i]] = old;
    }
    return 0;
}

static int retirements(void) {
    RnrCareerRules rules;
    rnr_career_rules(&rules, NULL, 15);
    rules.prizes[3] = 1000;
    static const unsigned points[] = {4,2,1,0};
    for (unsigned first = 0; first < 4; ++first) {
        for (unsigned quit = 0; quit < 16; ++quit) {
            uint8_t r[0x1400] = {0};
            RnrCareer c;
            rnr_career_init(&c,&rules);
            c.entrants = 4;
            RnrTour tour = {.mode=RNR_POINTS_CUP, .target=1, .humans=4, .phase=RNR_TOUR_GRID};
            r[0xbff] = 2;
            r[0x355] = 18;
            r[0x356] = 6;
            r[0xe1c] = quit & 1;
            r[0xe1d] = (quit >> 1) & 1;
            r[0xe08] = r[0xe0c] = 2;
            for (unsigned i = 0; i < 4; ++i) {
                tour.drivers[i].hero = i;
                r[0xc39+i] = (uint8_t)((4+i-first)%4);
            }
            CHECK(rnr_career_complete(&c,&rules,r,quit));
            CHECK(rnr_tour_score(&tour,&c,r,quit));
            CHECK(!rnr_career_complete(&c,&rules,r,quit));
            CHECK(!rnr_tour_score(&tour,&c,r,quit));
            r[0x355] = 0;
            CHECK(rnr_results_pay(r,&rules));
            rnr_tour_finish(&tour,&c);
            CHECK(c.champion == (int)first && tour.winner == first+1);
            for (unsigned i = 0; i < 4; ++i) {
                unsigned place = r[0xc39+i], retired = (quit >> i) & 1u;
                unsigned reward = retired ? 0 : rules.prizes[place];
                unsigned cash = i < 2 ? decimal(r+0xe06+4*i,4) : c.drivers[i-2].cash;
                unsigned score = i < 2 ? r[0x2a8+i] : c.drivers[i-2].points;
                unsigned total = i < 2 ? decimal(r+0x2ac+2*i,2) : c.drivers[i-2].total;
                CHECK(cash == rules.starting_cash + reward);
                CHECK(score == points[place] && total == score && tour.drivers[i].points == score);
                CHECK(tour.drivers[i].streak == (unsigned)(!retired && place < 3));
            }
        }
    }
    return 0;
}

static int progression(void) {
    uint8_t points[4] = {8,10,16,16};
    CHECK(rnr_results_qualified(points,1,10,0) == 0);
    CHECK(rnr_results_qualified(points,2,10,0) == 2);
    CHECK(rnr_results_qualified(points,2,8,0) == 3);
    CHECK(rnr_results_qualified(points,3,16,0) == 7);
    CHECK(rnr_results_qualified(points,4,16,0) == 15);
    CHECK(!rnr_results_qualified(points,4,17,0));
    CHECK(rnr_results_qualified(points,2,17,1) == 3);
    CHECK(rnr_results_leader(points,2) == 1);
    CHECK(rnr_results_leader(points,4) == 2);
    points[0] = 16;
    CHECK(rnr_results_qualified(points,2,16,0) == 1);
    CHECK(rnr_results_leader(points,4) == 0);
    static const uint8_t length[] = {8,10,12,14,14,14}, last[] = {2,4,5};
    for (unsigned level = 0; level < 3; ++level) {
        uint8_t r[0x300] = {0};
        r[0x26f] = 0xff;
        CHECK(rnr_results_worlds(level) == last[level]+1u);
        for (unsigned planet = 0; planet <= last[level]; ++planet) {
            CHECK(r[0x299] == planet && !r[0x29a] && !r[0x29b]);
            for (unsigned i = 1; i < length[planet]; ++i) CHECK(rnr_results_next(r) == 1);
            CHECK(!rnr_results_next(r));
            CHECK(rnr_results_final(planet,0,level) == (planet == last[level]));
            if (planet == last[level]) r[0x26f] = 0;
            CHECK(rnr_results_advance(r,1));
        }
        CHECK(r[0x299] == 6 && !rnr_results_advance(r,1));
        r[0x26f] = 0xff;
        r[0x299] = 0;
        r[0x29a] = 1;
        CHECK(!rnr_results_advance(r,1));
        for (unsigned planet = 0; planet <= last[level]; ++planet) {
            for (int division = 1; division >= 0; --division) {
                CHECK(r[0x299] == planet && r[0x29a] == division && r[0x29b] == 0);
                CHECK(rnr_results_length(planet) == length[planet]);
                for (unsigned i = 1; i < length[planet]; ++i) {
                    CHECK(rnr_results_next(r) == 1);
                    CHECK(r[0x29b] == i);
                }
                CHECK(!rnr_results_next(r) && r[0x29b] == length[planet]-1);
                int final = planet == last[level] && !division;
                CHECK(rnr_results_final(planet,division,level) == final);
                if (final) r[0x26f] = 0;
                CHECK(rnr_results_advance(r,0));
            }
        }
        CHECK(r[0x299] == 6 && rnr_results_next(r) == -1);
        CHECK(!rnr_results_advance(r,0));
    }
    return 0;
}

int main(void) {
    return awards() || retirements() || progression();
}
