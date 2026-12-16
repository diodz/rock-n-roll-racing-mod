/* Standalone simulation, no browser, game library, CPU or audio device. */
#include "rnr_race.h"
#include "rnr_lap.h"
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
    printf("PASS independent clock, pause, lap, jet credit, podium and rewind (%zu bytes)\n",sizeof r);
    return 0;
}
