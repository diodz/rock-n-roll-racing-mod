/* Wall normals, direction quantization and fixed-point response. */
#include "rnr_wall.h"
#include <stdio.h>
#include <stdlib.h>

#define CHECK(cond) do { if (!(cond)) { \
    fprintf(stderr, "wall line %d: %s\n", __LINE__, #cond); exit(EXIT_FAILURE); \
} } while (0)

static void straight_and_height(void) {
    CHECK(rnr_wall_contact(4,90,19,0,0,18,0) == 12);
    CHECK(rnr_wall_contact(4,90,19,0,0,19,0) == RNR_WALL_CLEAR);
    CHECK(rnr_wall_contact(4,90,19,0,0,17,18) == 12);
    CHECK(rnr_wall_contact(4,90,19,0,0,128,128) == RNR_WALL_FALL);
    CHECK(rnr_wall_contact(4,90,19,0,0,127,127) == 12);
    for (unsigned t = 0; t < 2; ++t) {
        unsigned v = 4 + 17*t, u = v + 1;
        CHECK(rnr_wall_contact(v,90,20,0,0,0,0) == RNR_WALL_CLEAR);
        CHECK(rnr_wall_contact(v,90,153,0,0,0,0) == RNR_WALL_CLEAR);
        CHECK(rnr_wall_contact(v,90,154,0,0,0,0) == 13);
        CHECK(rnr_wall_contact(u,19,90,0,0,0,0) == 5);
        CHECK(rnr_wall_contact(u,20,90,0,0,0,0) == RNR_WALL_CLEAR);
        CHECK(rnr_wall_contact(u,153,90,0,0,0,0) == RNR_WALL_CLEAR);
        CHECK(rnr_wall_contact(u,154,90,0,0,0,0) == 4);
    }
    CHECK(rnr_wall_contact(23,0,0,0,0,0,0) == RNR_WALL_CLEAR);
}

static void corners(void) {
    CHECK(rnr_wall_arc(0,100) == 4);
    CHECK(rnr_wall_arc(30,5) == 0);
    CHECK(rnr_wall_arc(30,6) == 1);
    CHECK(rnr_wall_arc(30,19) == 1);
    CHECK(rnr_wall_arc(30,20) == 2);
    CHECK(rnr_wall_arc(30,44) == 2);
    CHECK(rnr_wall_arc(30,45) == 3);
    CHECK(rnr_wall_arc(30,149) == 3);
    CHECK(rnr_wall_arc(30,150) == 4);
    CHECK(rnr_wall_contact(8,0,0,18,0,0,0) == 9);
    CHECK(rnr_wall_contact(9,0,0,0,18,0,0) == 8);
    CHECK(rnr_wall_contact(8,0,0,19,0,0,0) == RNR_WALL_CLEAR);
    CHECK(rnr_wall_contact(8,0,0,153,0,0,0) == RNR_WALL_CLEAR);
    CHECK(rnr_wall_contact(8,0,0,154,0,0,0) == 4);
    CHECK(rnr_wall_contact(8,0,0,0,175,0,0) == 12);
    CHECK(rnr_wall_contact(8,0,0,176,0,0,0) == RNR_WALL_FALL);
    CHECK(rnr_wall_contact(9,0,0,110,110,0,0) == 9);
    CHECK(rnr_wall_contact(10,0,0,31,0,0,0) == 0);
    CHECK(rnr_wall_contact(10,0,0,32,0,0,0) == RNR_WALL_CLEAR);
    CHECK(rnr_wall_contact(10,0,0,172,0,0,0) == RNR_WALL_CLEAR);
    CHECK(rnr_wall_contact(10,0,0,173,0,0,0) == 5);
    CHECK(rnr_wall_contact(10,0,0,80,160,0,0) == 14);
    CHECK(rnr_wall_contact(11,0,0,70,140,0,0) == 15);
    CHECK(rnr_wall_contact(11,0,0,0,154,0,0) == 13);
}

static void junctions(void) {
    CHECK(!rnr_wall_junction(12,0,159));
    CHECK(rnr_wall_junction(17,8,160));
    CHECK(rnr_wall_contact(12,7,160,0,0,0,0) == 9);
    CHECK(rnr_wall_contact(17,8,160,0,0,0,0) == RNR_WALL_CLEAR);
    CHECK(rnr_wall_contact(12,160,160,0,0,0,0) == 0);
    CHECK(rnr_wall_contact(17,90,19,0,0,0,0) == 12);
    CHECK(rnr_wall_junction(13,19,91));
    CHECK(rnr_wall_contact(13,19,175,0,0,0,0) == RNR_WALL_CLEAR);
    CHECK(rnr_wall_contact(19,19,176,0,0,0,0) == 9);
    CHECK(rnr_wall_contact(13,160,90,0,0,0,0) == 4);
    CHECK(rnr_wall_junction(14,160,110));
    CHECK(rnr_wall_contact(14,160,7,0,0,0,0) == 8);
    CHECK(rnr_wall_contact(16,160,8,0,0,0,0) == RNR_WALL_CLEAR);
    CHECK(rnr_wall_contact(14,19,90,0,0,0,0) == 5);
    CHECK(rnr_wall_junction(18,40,19));
    CHECK(rnr_wall_contact(15,175,19,0,0,0,0) == RNR_WALL_CLEAR);
    CHECK(rnr_wall_contact(18,176,19,0,0,0,0) == 8);
    CHECK(rnr_wall_contact(15,90,160,0,0,0,0) == 13);
    CHECK(!rnr_wall_junction(20,0,0));
    CHECK(rnr_wall_contact(20,19,19,0,0,0,0) == 1);
    CHECK(rnr_wall_contact(20,160,160,0,0,0,0) == 0);
    CHECK(rnr_wall_contact(20,20,0,0,0,0,0) == RNR_WALL_CLEAR);
}

static void response(void) {
    static const int8_t vectors[16][2] = {
        {2,0},{2,-1},{2,-2},{1,-2}, {0,-2},{-1,-2},{-2,-2},{-2,-1},
        {-2,0},{-2,1},{-2,2},{-1,2}, {0,2},{1,2},{2,2},{2,1}
    };
    for (unsigned i=0; i<16; ++i)
        CHECK(rnr_wall_sector(vectors[i][0],vectors[i][1]) == i);
    CHECK(rnr_wall_sector(0,0) == 0);
    CHECK(rnr_wall_sector(-128,127) == 9);
    CHECK(rnr_wall_speed(0,255) == 10);
    CHECK(rnr_wall_speed(48,128) == 24);
    CHECK(rnr_wall_speed(48,255) == 47);
    CHECK(rnr_wall_component(12,64) == 6);
    CHECK(rnr_wall_component(12,-64) == -6);
    CHECK(rnr_wall_component(11,-64) == -6);
    CHECK(rnr_wall_component(11,64) == 5);
    CHECK(rnr_wall_component(64,-128) == 64);
}

int main(void) {
    straight_and_height();
    corners();
    junctions();
    response();
    puts("PASS wall contacts and response");
    return 0;
}
