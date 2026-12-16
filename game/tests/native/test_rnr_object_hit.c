#include "rnr_object_hit.h"
#include <stdio.h>
#include <stdlib.h>

#define CHECK(cond) do { if (!(cond)) { \
    fprintf(stderr,"object hit line %d: %s\n",__LINE__,#cond); exit(EXIT_FAILURE); \
} } while (0)

static void eligibility(void) {
    for (unsigned i = 0; i < 4; ++i) {
        CHECK(rnr_object_eligible(i,(uint16_t)i,0,0) == RNR_HIT_OWNER);
        CHECK(rnr_object_eligible(i,RNR_HIT_NO_OWNER,0,0) == RNR_HIT_DISABLED);
        CHECK(rnr_object_eligible(i,9999,1,0) == RNR_HIT_FINISHED);
        CHECK(rnr_object_eligible(i,9999,1,1) == RNR_HIT_OVERLAP);
        CHECK(rnr_object_eligible(i,(uint16_t)(i+256),6,2) == RNR_HIT_OVERLAP);
    }
}

static void boundaries(RnrObjectPoint limits) {
    /* Center runs through zero on both axes. Touching even one outer
       face is a miss. Check both sides and the first failing axis. */
    RnrObjectCar car = {65528,65524,30,6,1};
    for (int sign = -1; sign <= 1; sign += 2) {
        RnrObjectPoint p = {(uint16_t)(sign*(limits.x-1)),(uint16_t)(sign*(limits.y-1)),
                            (uint16_t)(30+sign*(limits.z-1))};
        CHECK(rnr_object_overlap(car,p,limits) == RNR_HIT_OVERLAP);
        p.z = (uint16_t)(p.z + sign);
        CHECK(rnr_object_overlap(car,p,limits) == RNR_HIT_FAR_Z);
        p.y = (uint16_t)(p.y + sign);
        CHECK(rnr_object_overlap(car,p,limits) == RNR_HIT_FAR_Y);
        p.x = (uint16_t)(p.x + sign);
        CHECK(rnr_object_overlap(car,p,limits) == RNR_HIT_FAR_X);
    }
}

static void targeting(void) {
    RnrObjectPoint p = {15,32,65535};
    RnrObjectCar car = {12,40,0,6,1};
    CHECK(rnr_object_distance(car,p) == 11);
    p.x = (uint16_t)(car.x+32768);
    p.y = (uint16_t)(car.y+32768);
    CHECK(rnr_object_distance(car,p) == 0);
    uint16_t scores[4] = {65535,65535,65535,65535};
    CHECK(rnr_object_nearest(scores) == RNR_HIT_NO_TARGET);
    for (unsigned i = 0; i < 4; ++i) {
        scores[i] = 100;
        CHECK(rnr_object_nearest(scores) == i);
    }
    scores[0] = scores[2] = 5;
    CHECK(rnr_object_nearest(scores) == 2);
    scores[1] = 4;
    CHECK(rnr_object_nearest(scores) == 1);
}

int main(void) {
    eligibility();
    boundaries(RNR_HIT_NORMAL);
    boundaries(RNR_HIT_REVERSE);
    boundaries(RNR_HIT_WIDE);
    targeting();
    for (unsigned i = 0; i < 65536; ++i) {
        uint16_t a = (uint16_t)(i+5712);
        unsigned expected = i < 32768 ? i : 65536-i;
        CHECK(rnr_object_gap(a,5712) == expected);
        CHECK(rnr_object_gap(5712,a) == expected);
    }
    for (unsigned i = 0; i < 256; ++i) {
        uint8_t reversed = rnr_object_reverse((uint8_t)i);
        CHECK((uint8_t)(reversed+i) == 0);
        CHECK(rnr_object_reverse(reversed) == i);
    }
    puts("object hit: eligibility, overlap, targeting and reversal passed");
    return 0;
}
