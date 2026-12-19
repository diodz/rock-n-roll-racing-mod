/* Standalone simulation, no browser, game library, CPU or audio device. */
#include "rnr_race.h"
#include "rnr_equipment.h"
#include "rnr_events10.h"
#include "rnr_lap.h"
#include "rnr_motion10.h"
#include "rnr_respawn.h"
#include "rnr_damage.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define CHECK(x) do { if (!(x)) { fprintf(stderr,"race line %d: %s\n",__LINE__,#x); exit(1); } } while (0)
static RnrGrid g;
static RnrRace r;
static RnrRaceEvents ev;

static void frame(unsigned driver, uint16_t mask) {
    uint16_t pads[4] = {0};
    pads[driver] = mask;
    rnr_race_tick(&r,&g,pads,&ev);
}

static void wait_frames(unsigned n) {
    while (n--) frame(0,0);
}

static void prepare(void) {
    memset(&g,0,sizeof g);
    CHECK(rnr_damage_table(g.damage,NULL,0));
    memset(g.markers,255,sizeof g.markers);
    g.markers[0] = 1;
    g.markers[1] = 2;
    g.markers[2] = 3;
    g.markers[3] = 4;
    g.seed = 77;
    g.gravity = 4;
    g.laps = 2;
    for (unsigned i = 0; i < 8; ++i) {
        g.grid[16*i] = i ? 4 : 21;
        g.exits[i] = (uint8_t)(i+1);
    }
    g.selectors[17] = 3;
    g.selectors[0] = 16;
    for (unsigned i = 0; i < 4; ++i) {
        g.cars[i].hp = 8;
        g.cars[i].charges[0] = 2;
        g.cars[i].vehicle = (RnrVehicle){
            .x=(521+96*i)*256,.y=(-260+48*(int)i)*256,.heading=28
        };
        g.cars[i].handling = (RnrHandling){
            .base_speed=32,.grip=224,.acceleration=156,.drag=-3,.damping=3,.road_level=4
        };
    }
}

static void retire(unsigned i) {
    frame(i,RACE_START);
    CHECK(r.paused == i+1);
    frame((i+1)%4,RACE_START);
    CHECK(r.paused == i+1);
    frame(i,RACE_RIGHT);
    frame(i,RACE_START);
    CHECK(!r.paused && !r.cars[i].laps && r.retired & (1u<<i));
    frame(0,0);
}

/* Starting on the stripe's outer edge, travel eight pixels across it and
   eight pixels sideways in the same update. Both orientations are legal. */
static RnrRaceCar *approach(int vertical, unsigned laps) {
    prepare();
    g.refined = 1;
    g.start = 27;
    g.grid[16*27] = vertical ? 22 : 21;
    g.grid[16*27+3] = 2;
    g.selectors[18] = 3;
    g.exits[27] = vertical ? 19 : 26;
    g.cars[0].vehicle = (RnrVehicle){
        .x=(vertical ? 563 : 498)*256,.y=(vertical ? 53 : 62)*256,
        .heading=vertical ? 0 : 16,.vx=vertical ? 32 : -32,.speed=32
    };
    CHECK(rnr_race_begin(&r,&g,1));
    r.phase = RACE_GREEN;
    RnrRaceCar *c = r.cars;
    c->cursor = RNR_LAP_READY;
    c->laps = (uint8_t)laps;
    c->bonus = 1000;
    rnr_motion_jet(c);
    CHECK(c->road.cell == 27 && (vertical ? c->road.u : c->road.v) == 187);
    return c;
}

/* Display frames are shorter than the physics update. A one-frame tap
   of each button must work on both sides of the update boundary. */
static void boosted_jump(int jump_first) {
    for (unsigned offset = 0; offset < 3; ++offset) {
        prepare();
        memcpy(g.cars[0].equipment,(uint8_t[]){3,6,7},3);
        g.cars[0].charges[1] = g.cars[0].charges[2] = 2;
        CHECK(rnr_race_begin(&r,&g,4));
        r.phase = RACE_GREEN;
        wait_frames(offset);
        frame(0,jump_first ? RACE_X : RACE_A);
        if (jump_first) {
            wait_frames(5);
            CHECK(r.cars[0].air && r.cars[0].jet && !r.cars[0].boost);
        }
        RnrRace checkpoint = r, expected;
        for (int replay = 0; replay < 2; ++replay) {
            r = checkpoint;
            frame(0,jump_first ? RACE_A : RACE_X);
            wait_frames((jump_first ? 8 : 7)-offset);
            const RnrRaceCar *c = &r.cars[0];
            CHECK(c->air && c->jet && c->boost == 18);
            CHECK(c->vehicle.speed > 0 && c->charges[1] == 1 && c->charges[2] == 1);
            if (!replay) expected = r;
            else CHECK(!memcmp(&r,&expected,sizeof r));
        }
    }
}

static void automatic_fire(void) {
    for (unsigned offset=0; offset<3; ++offset) {
        prepare();
        g.cars[0].equipment[0] = RNR_MINIGUN;
        g.cars[0].model = 5;
        CHECK(rnr_race_begin(&r,&g,4));
        r.phase = RACE_GREEN;
        RnrRaceCar *c = r.cars;
        CHECK(c->charges[0] == 12);
        wait_frames(offset);
        frame(0,RACE_Y);
        wait_frames(14-offset);
        CHECK(c->charges[0] == 11);
        /* A full second of continuous fire across 60 display frames. */
        unsigned shots = 0;
        for (unsigned f=0; f<60; ++f) {
            frame(0,RACE_Y);
            shots += ev.minigun;
        }
        CHECK(shots == 6 && c->charges[0] == 5);
        wait_frames(9);
        CHECK(c->charges[0] == 5);
        c->cursor = RNR_LAP_READY;
        c->vehicle.x = 541*256;
        wait_frames(3);
        CHECK((ev.lap&1) && c->charges[0] == 12 && c->laps == 1);
    }
}

static void fuse_clock(void) {
    prepare();
    g.cars[0].equipment[0] = RNR_DYNAMITE;
    CHECK(rnr_race_begin(&r,&g,4));
    r.phase = RACE_GREEN;
    frame(0,RACE_Y);
    wait_frames(2);
    CHECK(ev.rear == 1 && r.cars[0].charges[0] == 1 && r.objects[0].life == 40);
    wait_frames(60);
    frame(0,RACE_START);
    wait_frames(58);
    CHECK(r.paused && r.objects[0].life == 20);
    frame(0,RACE_START);
    CHECK(!r.paused && r.objects[0].life == 20);
    wait_frames(59);
    CHECK(!ev.detonate && r.objects[0].life == 1 && r.cars[0].hp == 8);
    frame(0,0);
    CHECK(ev.detonate == 1 && ev.hit == 1 && r.cars[0].hp == 4 && r.cars[0].air);
    frame(0,0);
    CHECK(!ev.detonate && !ev.hit);
}

static void airborne_finish(void) {
    for (int vertical=0; vertical<2; ++vertical) {
        RnrRaceCar *c = approach(vertical,1);
        wait_frames(3);
        CHECK(c->road.tile == RNR_FALL_TILE && c->air && !c->fall);
        CHECK(ev.finish == 1 && ev.lap == 1 && !c->laps && c->place == 0);
        CHECK(r.phase == RACE_FINISH && r.finished == 1 && !c->returning);
        RnrRace crossing = r;
        unsigned effects = 0, descent = 0, explosion = 0;
        for (unsigned n=0; n<80 && r.phase != RACE_PODIUM; ++n) {
            wait_frames(3);
            CHECK(!ev.lap && !ev.finish && !ev.knockout && !ev.return_car);
            CHECK(c->place == 0 && !c->laps && c->bonus == 1000);
            if (c->fall) ++descent;
            if (ev.wreck & 1) {
                ++effects;
                CHECK(descent == RNR_FALL_TICKS && c->wreck == RNR_WRECK_TICKS);
            }
            if (c->wreck) ++explosion;
        }
        CHECK(r.phase == RACE_PODIUM && effects == 1 && explosion == RNR_WRECK_TICKS);
        CHECK(!c->returning && !c->hp && r.finished == 1);

        /* Carry the landing strip far enough for the full jump. */
        r = crossing;
        for (int cell=0; cell<64; ++cell) {
            if (cell == 27) continue;
            g.grid[16*cell] = 4;
            memset(g.grid+16*cell+3,2,7);
        }
        for (int n=0; n<35; ++n) {
            wait_frames(3);
            CHECK(!(ev.wreck & 1) && !c->fall && !c->wreck && c->hp);
        }
        CHECK(r.phase == RACE_PODIUM && !c->air && c->place == 0);

        c = approach(vertical,2);
        wait_frames(3);
        CHECK(ev.lap == 1 && !ev.finish && c->laps == 1 && !c->cursor);
        CHECK(c->charges[0] == 2 && c->air);
        c = approach(vertical,1);
        c->cursor = 1;
        wait_frames(3);
        CHECK(c->laps && !ev.finish && !ev.lap);

        /* Leaving the finish cell an update early must not turn the
           entire adjacent cell into a second finish line. */
        c = approach(vertical,1);
        c->vehicle.y += 2*256;
        wait_frames(3);
        CHECK(c->road.tile == RNR_FALL_TILE && c->laps && !ev.lap);
        wait_frames(3);
        CHECK(c->laps && !ev.lap);
    }
}

int main(void) {
    prepare();
    CHECK(!rnr_race_begin(&r,&g,5));
    CHECK(rnr_race_begin(&r,&g,4));
    CHECK(r.phase == RACE_GRID && r.random == 77 && r.countdown == 48);
    wait_frames(143);
    CHECK(r.phase == RACE_GRID && r.countdown == 1);
    frame(0,0);
    CHECK(r.phase == RACE_GREEN && !r.countdown);
    RnrRace checkpoint = r;
    frame(0,RACE_GAS);
    CHECK(r.pressed[0] == RACE_GAS);
    wait_frames(2);
    CHECK(!r.pressed[0] && r.cars[0].last_pad == RACE_GAS);
    RnrRace after = r;
    r = checkpoint;
    frame(0,RACE_GAS);
    wait_frames(2);
    CHECK(!memcmp(&after,&r,sizeof r));

    /* Checkpoint credit alone cannot complete a lap. Put a car in the
       start cell one pixel short, then physically cross the stripe. */
    r = checkpoint;
    RnrRaceCar *c = r.cars;
    c->cursor = RNR_LAP_READY;
    c->credit = 4;
    c->charges[0] = 0;
    c->vehicle.x = 503*256;
    wait_frames(3);
    CHECK(c->laps == 2 && !ev.lap && !c->charges[0]);
    c->vehicle.x = 521*256 + 20*256;
    wait_frames(3);
    CHECK(c->laps == 1 && (ev.lap & 1) && c->charges[0] == 2 && !c->cursor);
    wait_frames(3);
    CHECK(c->laps == 1 && !ev.lap);

    /* One extended skip per paid jet. Visits before the final marker
       do not arm a lap early, even though the next marker is END. */
    r = checkpoint;
    g.jet_skips = 3;
    c->jet = 1;
    c->vehicle.x += 288*256;
    c->vehicle.y += 144*256;
    wait_frames(3);
    CHECK(c->cursor == 3 && c->credit == 3 && !c->jet);
    wait_frames(3);
    CHECK(c->cursor == 3 && c->laps == 2);

    r = checkpoint;
    retire(2);
    CHECK(r.cars[2].place == 3);
    retire(0);
    retire(3);
    CHECK(r.phase == RACE_GREEN);
    retire(1);
    CHECK(r.phase == RACE_FINISH && r.retired == 15);
    wait_frames(45);
    CHECK(r.phase == RACE_PODIUM && !r.finished);
    CHECK(r.cars[1].place == 0 && r.cars[0].place == 2 && r.cars[3].place == 1);
    after = r;
    wait_frames(5);
    CHECK(!memcmp(&after,&r,sizeof r));

    r = checkpoint;
    r.humans = 1;
    c->cursor = RNR_LAP_READY;
    c->vehicle.x = 541*256;
    c->laps = 1;
    c->credit = 8;
    r.cars[1].credit = 4;
    r.cars[2].credit = 6;
    r.cars[3].credit = 5;
    wait_frames(3);
    CHECK(ev.finish == 1 && r.finished == 1 && r.phase == RACE_FINISH);
    wait_frames(45);
    CHECK(r.phase == RACE_PODIUM && !r.retired && r.cars[0].place == 0);
    CHECK(r.cars[2].place == 1 && r.cars[3].place == 2 && r.cars[1].place == 3);
    boosted_jump(0);
    boosted_jump(1);
    automatic_fire();
    fuse_clock();
    airborne_finish();
    printf("PASS clock, pause, lap, jet credit, airborne finish, podium and rewind (%zu bytes)\n",sizeof r);
    return 0;
}
