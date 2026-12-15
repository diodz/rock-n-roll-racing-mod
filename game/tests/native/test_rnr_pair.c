/* Standalone car contacts. No renderer, scheduler or game library needed. */
#include "rnr_pair.h"
#include <stdio.h>
#include <stdlib.h>

#define CHECK(cond) do { if (!(cond)) { \
    fprintf(stderr, "pair line %d: %s\n", __LINE__, #cond); exit(EXIT_FAILURE); \
} } while (0)

static const RnrPairCar racing = {.hp = 6, .laps = 1, .mass = 5};

static void eligibility(void) {
    RnrPairCar a = racing, b = racing;
    CHECK(rnr_pair_gate(a, b) == RNR_PAIR_CONTACT);
    a.hp = b.hp = a.laps = b.laps = 0;
    b.cooldown = 1;
    CHECK(rnr_pair_gate(a, b) == RNR_PAIR_COOLDOWN);
    CHECK(rnr_pair_gate(b, a) == RNR_PAIR_COOLDOWN);
    b.cooldown = 0;
    CHECK(rnr_pair_gate(a, b) == RNR_PAIR_HP_A);
    a.hp = 1;
    CHECK(rnr_pair_gate(a, b) == RNR_PAIR_HP_B);
    b.hp = 1;
    CHECK(rnr_pair_gate(a, b) == RNR_PAIR_LAPS_A);
    a.laps = 1;
    CHECK(rnr_pair_gate(a, b) == RNR_PAIR_LAPS_B);
}

static void bounds(void) {
    RnrPairCar a = racing, b = racing;
    a.x = 14;
    a.y = 7;
    a.z = 4;
    CHECK(rnr_pair_gate(a, b) == RNR_PAIR_X);
    CHECK(rnr_pair_gate(b, a) == RNR_PAIR_X);
    a.x = 13;
    CHECK(rnr_pair_gate(a, b) == RNR_PAIR_Y);
    CHECK(rnr_pair_gate(b, a) == RNR_PAIR_Y);
    a.y = 6;
    CHECK(rnr_pair_gate(a, b) == RNR_PAIR_Z);
    CHECK(rnr_pair_gate(b, a) == RNR_PAIR_Z);
    a.z = 3;
    CHECK(rnr_pair_gate(a, b) == RNR_PAIR_CONTACT);
    CHECK(rnr_pair_gate(b, a) == RNR_PAIR_CONTACT);

    a.x = b.y = INT16_MIN;
    b.x = a.y = INT16_MAX;
    a.z = 255;
    CHECK(rnr_pair_gate(a, b) == RNR_PAIR_CONTACT);
    a.z = 128;
    CHECK(rnr_pair_gate(a, b) == RNR_PAIR_Z);
    b.x = 0;
    CHECK(rnr_pair_gate(a, b) == RNR_PAIR_X);
}

static void impulses(void) {
    static const struct {
        int8_t va, vb;
        uint8_t ma, mb;
        int8_t a, b;
    } vectors[] = {
        {20,-15,5,5,-15,20}, {-7,14,2,6,23,2}, {15,-8,2,6,-66,-52},
        {63,64,5,5,62,63}, {-64,-65,5,5,-66,-64},
        {-128,127,5,9,-66,-66}, {-120,125,33,249,-66,-66},
        {-63,63,21,8,-8,62}, {15,-8,0,255,-9,14}, {64,0,4,8,62,-66}
    };
    for (size_t i = 0; i < sizeof vectors / sizeof vectors[0]; ++i) {
        RnrPairAxis v = rnr_pair_axis(vectors[i].va, vectors[i].vb, vectors[i].ma, vectors[i].mb);
        CHECK(v.a == vectors[i].a && v.b == vectors[i].b);
    }
}

static void damage(void) {
    CHECK(rnr_pair_priority(8, 8) == 1);
    CHECK(rnr_pair_priority(255, 8) == 0);
    CHECK(rnr_pair_priority(8, 255) == 1);
    CHECK(rnr_pair_severity(7, 0) == 0 && rnr_pair_severity(8, 0) == 2);
    CHECK(rnr_pair_severity(0, 8) == 0 && rnr_pair_severity(0, 9) == 2);
    CHECK(rnr_pair_severity(29, 0) == 2 && rnr_pair_severity(30, 0) == 4);
    CHECK(rnr_pair_severity(0, 30) == 2 && rnr_pair_severity(0, 31) == 4);
    CHECK(rnr_pair_severity(-128, 127) == 4 && rnr_pair_severity(127, -128) == 4);
    CHECK(rnr_pair_hit(1, 31, 0, 1).heading == 0);
    CHECK(rnr_pair_hit(1, 31, 4, 0).hp == 0);
    CHECK(rnr_pair_hit(2, 0, 2, 0).hp == 1);
    CHECK(rnr_pair_hit(2, 0, 4, 1).hp == 2);
}

static void resolve(void) {
    RnrPairCar a = racing, b = racing, c = racing;
    a.vx = 45;
    b.vy = -20;
    rnr_pair_resolve(&a, &b);
    CHECK(a.vx == -2 && b.vx == 47 && a.vy == -18 && b.vy == -2);
    CHECK(a.hp == 4 && b.hp == 6 && a.heading == 0 && b.heading == 0);
    CHECK(a.cooldown == 15 && b.cooldown == 15 && a.slip == 10 && b.slip == 10);
    /* A third car in the same cell cannot immediately hit either car. */
    rnr_pair_resolve(&a, &c);
    rnr_pair_resolve(&b, &c);
    CHECK(!c.cooldown && !c.slip && c.hp == 6 && a.vx == -2 && b.vx == 47);
    a = b = racing;
    a.heading = 31;
    a.vy = 48;
    b.vy = -48;
    rnr_pair_resolve(&a, &b);
    CHECK(a.vy == -46 && b.vy == 46);
    CHECK(a.hp == 6 && b.hp == 6 && a.heading == 0 && b.heading == 1);
}

int main(void) {
    eligibility();
    bounds();
    impulses();
    damage();
    resolve();
    return 0;
}
