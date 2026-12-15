/* Ordered bot decisions, independent of racing state, timing and RNG. */
#include "rnr_rival.h"
#include <stdio.h>
#include <stdlib.h>

#define CHECK(cond) do { if (!(cond)) { \
    fprintf(stderr, "rival line %d: %s\n", __LINE__, #cond); exit(EXIT_FAILURE); \
} } while (0)

static const RnrRivalCar driving = {
    .hp = 2, .laps = 1, .tile = 4, .cell = 24, .next = 32, .u = 80, .v = 50, .heading = 4
};

static void eligibility(void) {
    RnrRivalCar a = driving, b = driving;
    a.hp = a.laps = b.hp = b.laps = 0;
    CHECK(rnr_rival_plan(a,b).gate == RNR_RIVAL_ACTOR_DOWN);
    a.hp = 2;
    CHECK(rnr_rival_plan(a,b).gate == RNR_RIVAL_FINISHED);
    b.laps = 2;
    CHECK(rnr_rival_plan(a,b).gate == RNR_RIVAL_TARGET_DOWN);
    b.hp = 1;
    CHECK(rnr_rival_plan(a,b).gate == RNR_RIVAL_NEAR);
    for (unsigned t = 0; t < 256; ++t) {
        b.tile = (uint8_t)t;
        RnrRivalGate gate = t >= 21 ? RNR_RIVAL_TARGET_OFF :
                            t >= 8 && t < 20 ? RNR_RIVAL_BEND : RNR_RIVAL_NEAR;
        CHECK(rnr_rival_plan(a,b).gate == gate);
        CHECK(rnr_rival_plan(b,a).gate == RNR_RIVAL_FINISHED);
    }
    a.laps = 1;
    b.tile = 8;
    CHECK(rnr_rival_plan(b,a).gate == RNR_RIVAL_NEAR);
    b.tile = 21;
    CHECK(rnr_rival_plan(b,a).gate == RNR_RIVAL_ACTOR_OFF);
}

static void lanes(void) {
    RnrRivalCar a = driving, b = driving;
    for (unsigned d = 0; d < 256; ++d) {
        b.cell = (uint8_t)(a.cell + d);
        a.next = 16;
        RnrRivalPlan p = rnr_rival_plan(a,b);
        CHECK(p.axis == 248 && p.delta == d);
        CHECK((p.gate != RNR_RIVAL_LANE) == (d == 0 || d == 8 || d == 248));
        if (d == 0 || d == 8) CHECK(p.gate == RNR_RIVAL_NEAR);
        if (d == 248) CHECK(p.gate == RNR_RIVAL_FORWARD);
        a.next = 25;
        p = rnr_rival_plan(a,b);
        CHECK(p.axis == 1 && p.delta == d);
        CHECK((p.gate != RNR_RIVAL_LANE) == (d == 0 || d == 1 || d == 255));
        if (d == 0 || d == 255) CHECK(p.gate == RNR_RIVAL_NEAR);
        if (d == 1) CHECK(p.gate == RNR_RIVAL_FORWARD);
    }
    b = driving;
    b.u++;
    CHECK(rnr_rival_plan(a,b).gate == RNR_RIVAL_FORWARD);
    b.route = 8;
    CHECK(rnr_rival_plan(a,b).gate == RNR_RIVAL_OPPOSITE);
    a.route = 23;
    RnrRivalPlan p = rnr_rival_plan(a,b);
    CHECK(p.actor_dir == 8 && p.target_dir == 8 && p.side);
    CHECK(p.actor_along == 142 && p.target_along == 142 && p.gate == RNR_RIVAL_NEAR);
    a.route = 24;
    CHECK(rnr_rival_plan(a,b).gate == RNR_RIVAL_OPPOSITE);
    b.route = 7;
    CHECK(rnr_rival_plan(a,b).gate == RNR_RIVAL_FORWARD);
}

static void range_and_heading(void) {
    RnrRivalCar a = driving, b = driving;
    for (unsigned n = 0; n < 256; ++n) {
        b.u = (uint8_t)(a.u + n);
        RnrRivalPlan p = rnr_rival_plan(a,b);
        CHECK(p.distance == n);
        CHECK(p.gate == (n < 10 || n >= 245 ? RNR_RIVAL_NEAR : RNR_RIVAL_FAR));
        b.v = a.v - 1;
        a.heading = (uint8_t)n;
        int aligned = n == 4 || n == 12 || n == 20 || n == 28;
        CHECK(rnr_rival_plan(a,b).gate == (aligned ? RNR_RIVAL_FORWARD : RNR_RIVAL_IDLE));
        a.mode = 1;
        CHECK(rnr_rival_plan(a,b).gate == (aligned ? RNR_RIVAL_FORWARD : RNR_RIVAL_FALLBACK));
        b.cooldown = 1;
        CHECK(rnr_rival_plan(a,b).gate == RNR_RIVAL_FALLBACK);
        b = driving;
        a.mode = 0;
    }
    a.route = b.route = 12;
    b.v--;
    b.u += 11;
    RnrRivalPlan p = rnr_rival_plan(a,b);
    CHECK(p.actor_along == 112 && p.target_along == 101);
    CHECK(p.distance == 245 && p.gate == RNR_RIVAL_NEAR);
}

static void boosts_and_rolls(void) {
    CHECK(!rnr_boost_ready(1, 1));
    CHECK(!rnr_boost_ready(0, 0));
    CHECK(rnr_boost_ready(0, 255));
    CHECK(rnr_boost_cell(24, 32) == 40);
    CHECK(rnr_boost_cell(24, 23) == 22);
    CHECK(rnr_boost_cell(1, 0) == 255);
    CHECK(rnr_boost_cell(254, 255) == 0);
    for (unsigned n = 0; n < 256; ++n) {
        uint8_t v = (uint8_t)n;
        CHECK(rnr_boost_tile(v) == (n < 8 || n == 20 || n == 21 || n == 22 || n >= 24));
        CHECK(rnr_rival_roll(RNR_RIVAL_NEAR,v) == (n % 16 == 0));
        CHECK(rnr_rival_roll(RNR_RIVAL_FORWARD,v) == (n % 16 == 0));
        CHECK(rnr_rival_roll(RNR_RIVAL_FALLBACK,v) == (n % 4 == 0));
        CHECK(rnr_rival_roll(RNR_RIVAL_BOOST,v) == (n % 4 == 3));
        CHECK(!rnr_rival_roll(RNR_RIVAL_IDLE,v));
    }
}

int main(void) {
    eligibility();
    lanes();
    range_and_heading();
    boosts_and_rolls();
    return 0;
}
