/* Driver decisions with synthetic roads and no machine state. */
#include "rnr_bot.h"
#include <stdio.h>
#include <stdlib.h>

#define CHECK(cond) do { if (!(cond)) { \
    fprintf(stderr, "bot line %d: %s\n", __LINE__, #cond); exit(EXIT_FAILURE); \
} } while (0)

static void pedals(void) {
    RnrBotRoad r = {.tile = 4, .next = 0, .alternate = 128};
    CHECK(rnr_bot_limit(&r) == 64);
    r.tile = 8;
    CHECK(rnr_bot_limit(&r) == 44);
    r.tile = 12;
    CHECK(rnr_bot_limit(&r) == 64);
    r.next = 128;
    CHECK(rnr_bot_limit(&r) == 44);
    r.next = 1;
    r.alternate = 2;
    CHECK(rnr_bot_limit(&r) == 64);
    r.junction = 1;
    CHECK(rnr_bot_limit(&r) == 44);
    r.tile = 20;
    CHECK(rnr_bot_limit(&r) == 64);
    CHECK(rnr_bot_pedals(43,44,0,0).throttle);
    CHECK(rnr_bot_pedals(44,44,0,0).brake);
    CHECK(rnr_bot_pedals(63,64,0,0).throttle);
    CHECK(rnr_bot_pedals(64,64,0,0).brake);

    RnrBotPedals p = {0};
    for (int i = 1; i <= 119; ++i) {
        p = rnr_bot_pedals(-1,64,p.coast,p.power);
        CHECK(p.coast == (i < 90 ? 90-i : 0));
        CHECK(p.power == (i < 90 ? 0 : 119-i));
        CHECK(p.throttle == (i >= 90) && !p.brake);
    }
    CHECK(rnr_bot_pedals(-128,64,p.coast,p.power).coast == 89);
    p = rnr_bot_pedals(65,64,2,0);
    CHECK(p.brake && !p.coast && !p.power);
    p = rnr_bot_pedals(65,64,1,0);
    CHECK(p.throttle && !p.coast && !p.power);
    p = rnr_bot_pedals(65,64,0,18);
    CHECK(p.throttle && !p.coast && !p.power);
}

static void lanes(void) {
    RnrBotRoad r = {.tile = 4, .current = 1, .next = 0, .u = 80, .v = 79};
    CHECK(rnr_bot_turn(&r,0).right);
    for (int i = 80; i < 112; ++i) {
        r.v = (uint8_t)i;
        RnrBotTurn t = rnr_bot_turn(&r,0);
        CHECK(!t.left && !t.right && !t.anticipated);
    }
    r.v = 112;
    CHECK(rnr_bot_turn(&r,0).left);
    r.speed = -2;
    CHECK(rnr_bot_turn(&r,0).right);
    r.current = 0;
    r.next = 8;
    r.speed = 2;
    r.u = 113;
    CHECK(rnr_bot_turn(&r,0).anticipated);
    r.v = 111;
    CHECK(rnr_bot_turn(&r,0).left);
    r.current = 16;
    CHECK(rnr_bot_turn(&r,0).right);
}

static void bends(void) {
    RnrBotRoad r = {.tile = 8, .current = 4, .next = 3, .distance = 24, .error = 2};
    RnrBotTurn t = rnr_bot_turn(&r,0);
    CHECK(t.armed && !t.left && !t.right);
    r.distance = 25;
    CHECK(rnr_bot_turn(&r,0).left);
    r.error = 253;
    t = rnr_bot_turn(&r,0);
    CHECK(t.armed && t.right);
    r.error = 128;
    CHECK(rnr_bot_turn(&r,0).right);
    RnrBotRoad corner = {.tile = 10, .current = 49, .next = 50, .distance = 26,
                         .error = 128, .speed = 44};
    CHECK(rnr_bot_turn(&corner,0).left);
    corner.tile = 8;
    CHECK(rnr_bot_turn(&corner,0).right);
    r.speed = -1;
    CHECK(rnr_bot_turn(&r,0).left);
    r.next = 128;
    r.alternate = 2;
    r.tile = 16;
    CHECK(rnr_bot_next(&r) == 2);
    CHECK(rnr_bot_turn(&r,0).left);
    r.error = 0;
    r.next_tile = 10;
    r.next_command = 1;
    CHECK(!rnr_bot_turn(&r,0).anticipated);
    t = rnr_bot_turn(&r,1);
    CHECK(t.anticipated && !t.armed && t.left);
}

static void junctions(void) {
    CHECK(rnr_bot_junction(12,8,20));
    CHECK(rnr_bot_junction(0,255,255));
    CHECK(!rnr_bot_junction(12,8,21));
    RnrBotRoad r = {.tile = 12, .current = 12, .next = 1, .alternate = 2, .direct_left = 1};
    RnrBotTurn t = rnr_bot_turn(&r,1);
    CHECK(!t.left && !t.right && t.armed);
    r.junction = 1;
    CHECK(rnr_bot_turn(&r,0).left);
    r.direct_left = 0;
    CHECK(rnr_bot_turn(&r,0).right);
    r.tile = 4;
    r.u = 79;
    r.next_tile = 12;
    for (int command = 0; command <= 4; ++command) {
        r.next_command = (uint8_t)command;
        for (int match = 0; match <= 1; ++match) {
            r.next_junction = (uint8_t)match;
            t = rnr_bot_turn(&r,1);
            CHECK(t.anticipated && !t.armed);
            CHECK(t.left == (command == 1 || (command == 3 && match)));
            CHECK(t.right == (command == 0 || (command == 2 && match)));
        }
    }
}

int main(void) {
    pedals();
    lanes();
    bends();
    junctions();
    puts("PASS bot speed limits, recovery, turns and junctions");
    return 0;
}
