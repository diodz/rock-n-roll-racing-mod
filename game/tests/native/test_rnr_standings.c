#include "rnr_standings.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define CHECK(cond) do { if (!(cond)) { \
    fprintf(stderr, "standings line %d: %s\n", __LINE__, #cond); exit(EXIT_FAILURE); \
} } while (0)

static void live_places(void) {
    const uint8_t gates[4] = {10,10,11,11}, elapsed[4] = {1,2,50,50};
    const uint8_t expected[4] = {3,2,0,0};
    for (unsigned i = 0; i < 4; ++i)
        CHECK(rnr_live_rank(i,gates,elapsed) == expected[i]);
    for (unsigned a = 0; a < 256; ++a) for (unsigned b = 0; b < 256; ++b) {
        uint8_t marks[4] = {(uint8_t)a,(uint8_t)b,(uint8_t)b,(uint8_t)b};
        const uint8_t same[4] = {127,127,127,127}, later[4] = {0,128,128,128};
        CHECK(rnr_live_rank(0,marks,later) == (a <= b ? 3 : 0));
        CHECK(rnr_live_rank(0,same,marks) == (a < b ? 3 : 0));
        CHECK(rnr_new_finisher((uint8_t)a,(uint8_t)b) == (a != 0 && b == 0));
    }
}

static void incomplete_podium(void) {
    /* P3 has more total gates but P4 is ahead within the current lap. */
    uint8_t finish[4] = {0,1,8,8}, gates[4] = {60,60,43,24};
    uint8_t cursor[4] = {0,0,11,13}, elapsed[4] = {0};
    CHECK(rnr_live_rank(2,gates,elapsed) == 2);
    CHECK(rnr_fill_car(finish,cursor) == 3);
    cursor[3] = 11;
    CHECK(rnr_fill_car(finish,cursor) == 2);
    /* A retirement can reserve the last place before the leader finishes. */
    uint8_t retired[4] = {3,8,8,8}, empty[4] = {0};
    CHECK(rnr_fill_car(retired,empty) == 1);
    CHECK(rnr_place_taken(3,retired));
    CHECK(!rnr_place_taken(0,retired));
}

static void permutations(void) {
    unsigned count = 0;
    for (unsigned packed = 0; packed < 256; ++packed) {
        uint8_t ranks[4], cars[4];
        unsigned places = 0;
        for (unsigned i = 0; i < 4; ++i) {
            ranks[i] = (packed >> (2*i)) & 3;
            places |= 1u << ranks[i];
        }
        CHECK(rnr_invert_standings(ranks,cars) == (places == 15));
        if (places != 15) continue;
        ++count;
        for (unsigned i = 0; i < 4; ++i) CHECK(cars[ranks[i]] == i);
        /* Retain each possible subset of real finishers. Place the rest
           from checkpoint cursors chosen to reproduce this permutation. */
        for (unsigned mask = 0; mask < 16; ++mask) {
            uint8_t order[4], cursor[4];
            for (unsigned i = 0; i < 4; ++i) {
                order[i] = mask & (1u << i) ? ranks[i] : 8;
                cursor[i] = (uint8_t)(15-ranks[i]);
            }
            for (uint8_t place = 0; place < 4; ++place) {
                if (rnr_place_taken(place,order)) continue;
                uint8_t car = rnr_fill_car(order,cursor);
                CHECK(car == cars[place]);
                order[car] = place;
            }
            CHECK(!memcmp(order,ranks,4));
            CHECK(rnr_fill_car(order,cursor) == RNR_NO_CAR);
        }
    }
    CHECK(count == 24);
    const uint8_t invalid[4] = {0,1,2,255};
    uint8_t cars[4];
    CHECK(!rnr_invert_standings(invalid,cars));
}

int main(void) {
    live_places();
    incomplete_podium();
    permutations();
    puts("PASS live places, finish edges, 24 podium orders and 384 partial results");
    return 0;
}
