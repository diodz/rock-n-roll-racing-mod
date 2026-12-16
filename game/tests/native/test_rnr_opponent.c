#include "rnr_opponent.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define CHECK(cond) do { if (!(cond)) { \
    fprintf(stderr,"opponent line %d: %s\n",__LINE__,#cond); exit(EXIT_FAILURE); \
} } while (0)

static uint8_t tiles[64][16], exits[64], markers[16];

static void road(unsigned here, unsigned shape, unsigned next) {
    tiles[here][0] = (uint8_t)shape;
    exits[here] = (uint8_t)next;
}

static RnrOpponentInput straight(void) {
    memset(tiles,0,sizeof tiles);
    memset(exits,255,sizeof exits);
    memset(markers,255,sizeof markers);
    for (unsigned i=0; i<64; ++i) tiles[i][0] = 23;
    for (unsigned i=24; i<31; ++i) road(i,4,i+1);
    RnrOpponentInput in = {
        .seat=2, .preset=3, .tiles=tiles[0], .exits=exits, .markers=markers
    };
    in.cars[2] = (RnrOpponentCar){
        .cell=27, .previous=26, .next=28, .u=92, .v=92, .heading=28,
        .speed=30, .vx=21, .vy=21, .hp=6, .laps=3
    };
    return in;
}

static void settings(void) {
    RnrOpponentInput in = straight();
    uint8_t speeds[10] = {0};
    for (unsigned i=0; i<=10; ++i) {
        in.preset = (uint8_t)i;
        RnrOpponentOutput p = rnr_opponent_plan(&in);
        if (!i || i==10) { CHECK(!p.active && !p.throttle && !p.brake); continue; }
        CHECK(p.active && p.heading == 28 && !p.left && !p.right);
        CHECK(!p.corner && !p.avoiding && !p.passing);
        CHECK(!(p.throttle && p.brake));
        speeds[i] = p.target_speed;
    }
    for (unsigned i=1; i<=7; i+=3) {
        CHECK(speeds[i] < speeds[i+1] && speeds[i+1] < speeds[i+2]);
    }
    for (unsigned i=1; i<=3; ++i)
        CHECK(speeds[i+3] < speeds[i] && speeds[i] < speeds[i+6]);
    in.preset = 3;
    in.cars[2].hp = 0;
    CHECK(!rnr_opponent_plan(&in).active);
    in.cars[2].hp = 1;
    in.cars[2].laps = 0;
    CHECK(!rnr_opponent_plan(&in).active);
    in.cars[2].laps = 1;
    in.cars[2].cell = 255;
    CHECK(!rnr_opponent_plan(&in).active);
    in.seat = 4;
    CHECK(!rnr_opponent_plan(&in).active);
    CHECK(!rnr_opponent_plan(NULL).active);
}

static void navigation(void) {
    RnrOpponentInput in = straight();
    RnrOpponentCar *a = &in.cars[2];
    /* One visit heads east and the other heads north. The default exit
       only encodes the latter. Route history must distinguish them. */
    road(35,5,27); road(19,5,11);
    a->vx = a->vy = 0;
    for (unsigned tile=12; tile<=20; ++tile) {
        road(27,tile,19);
        a->previous = 26;
        CHECK(rnr_opponent_plan(&in).heading == 28);
        a->previous = 35;
        CHECK(rnr_opponent_plan(&in).heading == 4);
    }
    a->previous = 27;
    markers[0] = 29;
    CHECK(rnr_opponent_plan(&in).heading == 28);
    a->checkpoint = 1;
    markers[1] = 19;
    CHECK(rnr_opponent_plan(&in).heading == 4);
    /* A T without a through lane must join the other road. */
    a->previous = 26;
    road(28,4,27);
    CHECK(rnr_opponent_plan(&in).heading == 4);
    /* A jump has no exit entry. Maintain speed and continue straight. */
    road(28,4,29); road(27,23,255);
    RnrOpponentOutput p = rnr_opponent_plan(&in);
    CHECK(p.heading == 28 && p.throttle && p.target_speed == 48);
    /* Late braking on the approach, then aim toward the turn's exit. */
    road(27,4,28); road(28,8,36);
    a->speed = 42; a->u = 172;
    p = rnr_opponent_plan(&in);
    CHECK(p.corner && p.brake && !p.throttle);
    a->previous=27; a->cell=28; a->u=92;
    p = rnr_opponent_plan(&in);
    CHECK(p.corner && p.heading == 20 && p.left);
    road(28,4,27);
    CHECK(rnr_opponent_plan(&in).heading == 12);
    /* Index 31 cannot wrap east to the first column of the next row. */
    a->previous=30; a->cell=31; a->next=32; road(31,4,32);
    CHECK(!rnr_opponent_plan(&in).active);
}

static void queue(void) {
    RnrOpponentInput in = straight();
    RnrOpponentCar near_car = in.cars[2], far_car = in.cars[2];
    near_car.u += 25;
    far_car.u += 40;
    far_car.vx = far_car.vy = far_car.speed = 0;
    for (unsigned i=0; i<2; ++i) {
        in.cars[i] = near_car;
        in.cars[1-i] = far_car;
        RnrOpponentOutput p = rnr_opponent_plan(&in);
        CHECK(p.avoiding && !p.passing && p.target_speed == 44 && p.throttle && !p.brake);
    }
}

static void traffic(void) {
    RnrOpponentInput in = straight();
    RnrOpponentCar *other = &in.cars[0];
    *other = in.cars[2];
    other->speed = 8; other->vx = other->vy = 6;
    other->u = 150; other->v = 98;
    RnrOpponentOutput p = rnr_opponent_plan(&in);
    CHECK(p.passing && p.avoiding && p.right);
    other->v = 86;
    p = rnr_opponent_plan(&in);
    CHECK(p.passing && p.avoiding && p.left);
    other->u = 120;
    p = rnr_opponent_plan(&in);
    CHECK(p.brake && !p.throttle);
    other->u = 60;
    CHECK(!rnr_opponent_plan(&in).avoiding);
    other->u = 120; other->hp = 0;
    CHECK(!rnr_opponent_plan(&in).passing);
    other->hp = 1; other->laps = 0;
    CHECK(!rnr_opponent_plan(&in).passing);
    other->laps = 1; other->air = 1;
    CHECK(!rnr_opponent_plan(&in).avoiding);
    other->air = 0; other->vx = other->vy = -10;
    p = rnr_opponent_plan(&in);
    CHECK(p.avoiding && !p.passing);
    other->hp = 0;
    tiles[28][14] = 2; tiles[28][15] = 7;
    p = rnr_opponent_plan(&in);
    CHECK(p.avoiding && !p.passing && p.left);
    in.preset = 1;
    CHECK(!rnr_opponent_plan(&in).avoiding);
    in.cars[2].u = 140;
    CHECK(rnr_opponent_plan(&in).avoiding);
    tiles[28][14] = 1;
    CHECK(rnr_opponent_plan(&in).right);
    in.cars[2].air = 1;
    CHECK(!rnr_opponent_plan(&in).avoiding);
}

int main(void) {
    settings();
    navigation();
    traffic();
    queue();
    puts("opponents: presets, turns, crossings, jumps, traffic and hazards passed");
    return 0;
}
