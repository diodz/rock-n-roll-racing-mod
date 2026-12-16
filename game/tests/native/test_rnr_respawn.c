#include "rnr_respawn.h"
#include <stdio.h>
#include <stdlib.h>

#define CHECK(cond) do { if (!(cond)) { \
    fprintf(stderr, "respawn line %d: %s\n", __LINE__, #cond); exit(EXIT_FAILURE); \
} } while (0)

static void timers(void) {
    CHECK(RNR_WRECK_DELAY == 40 && RNR_RETURN_DELAY == 4 && RNR_RESTORE_CUE == 3);
    uint8_t timer = RNR_WRECK_DELAY;
    unsigned cues = 0;
    for (int ticks = 1; ticks <= 40; ++ticks) {
        CHECK(rnr_respawn_tick(1,2,timer) == timer);
        CHECK(rnr_respawn_tick(0,0,timer) == timer);
        timer = rnr_respawn_tick(0,2,timer);
        CHECK(timer == 40 - ticks);
        if (timer == RNR_RESTORE_CUE) ++cues;
    }
    CHECK(cues == 1);
    CHECK(rnr_respawn_tick(0,1,0) == 0);
    CHECK(rnr_respawn_tick(0,1,255) == 254);
    CHECK(rnr_respawn_tick(0,1,RNR_RETURN_DELAY) == RNR_RESTORE_CUE);
}

static void reentry(void) {
    CHECK(rnr_respawn_heading(27,19) == 0);
    CHECK(rnr_respawn_heading(27,26) == 3);
    CHECK(rnr_respawn_heading(27,28) == 4);
    CHECK(rnr_respawn_heading(27,35) == 8);
    CHECK(rnr_respawn_heading(9,0) == 127);
    CHECK(rnr_respawn_heading(0,255) == 3);
    CHECK(rnr_respawn_heading(255,0) == 4);
    CHECK(rnr_respawn_height(239,1) == 255);
    CHECK(rnr_respawn_height(240,1) == 0);
    CHECK(rnr_respawn_height(255,0) == 255);
}

static void falling(void) {
    RnrFall fall = {0,17,252};
    for (int ticks = 1; ticks <= 11; ++ticks) {
        fall = rnr_fall_step(fall.remaining,fall.vx,fall.vy);
        CHECK(fall.remaining == 11 - ticks);
        CHECK(fall.vx == (ticks < 9 ? 17 - 2*ticks : 0));
        CHECK(fall.vy == 4*(ticks-1));
    }
    for (int x = -128; x < 128; ++x) {
        fall = rnr_fall_step(1,(uint8_t)x,(uint8_t)x);
        int moved = fall.vx < 128 ? fall.vx : fall.vx - 256;
        CHECK(fall.remaining == 0);
        CHECK(abs(moved) == (abs(x) < 2 ? 0 : abs(x) - 2));
        CHECK(x * moved >= 0);
        CHECK(fall.vy == (uint8_t)(x+4));
    }
}

static void debris(void) {
    const uint16_t speeds[] = {0xfd00,0xfe00,0xff00,0,0x100,0x200,0x300,0x400};
    for (unsigned draw = 0; draw < 256; ++draw) {
        CHECK(rnr_debris_pattern(0,(uint8_t)draw) == draw % 4 * 4);
        CHECK(rnr_debris_pattern(1,(uint8_t)draw) == draw % 4 * 4);
        CHECK(rnr_debris_pattern(2,(uint8_t)draw) == draw % 8 * 4);
        CHECK(rnr_debris_pattern(5,(uint8_t)draw) == draw % 8 * 4);
        CHECK(rnr_debris_velocity((uint8_t)draw) == speeds[draw % 8]);
        CHECK(rnr_debris_lift((uint8_t)draw) == 15 + draw % 8);
    }
}

int main(void) {
    timers();
    reentry();
    falling();
    debris();
    puts("PASS wreck and return delays, respawn headings, gap falls and debris draws");
    return 0;
}
