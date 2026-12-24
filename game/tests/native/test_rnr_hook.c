#include "rnr_hook.h"
#include "rnr_events10.h"
#include "rnr_motion10.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define CHECK(x) do { if (!(x)) { fprintf(stderr,"hook line %d: %s\n",__LINE__,#x); exit(1); } } while (0)
static RnrGrid g;
static RnrRace r;
static RnrRaceEvents ev;

static RnrVehicle position(int ahead, int side) {
    return (RnrVehicle){.x=(521+ahead-side)*256,.y=(-260+(ahead+side)/2)*256,.heading=28};
}

static void straight(int gap) {
    memset(&g,0,sizeof g);
    CHECK(rnr_damage_table(g.damage,NULL,0));
    memset(g.markers,255,sizeof g.markers);
    for (unsigned i = 0; i < 4; ++i) g.markers[i] = (uint8_t)(i+1);
    g.seed = 77;
    g.gravity = 4;
    g.laps = 3;
    g.refined = 1;
    for (unsigned i = 0; i < 8; ++i) {
        g.grid[16*i] = 4;
        g.exits[i] = (uint8_t)(i == 7 ? 7 : i+1);
    }
    g.selectors[0] = 16;
    for (unsigned i = 0; i < 4; ++i) {
        g.cars[i] = (RnrGridCar){
            .vehicle=position(i ? gap : 0,0), .hp=8, .mass=5, .shocks=32,
            .equipment={RNR_GRAPPLE,2,7}, .charges={2,2,2},
            .handling={.base_speed=32,.grip=224,.acceleration=156,.drag=-3,.damping=3,.road_level=4}
        };
    }
    CHECK(rnr_race_begin(&r,&g,4));
    r.phase = RACE_GREEN;
    r.cars[2].laps = r.cars[3].laps = 0;
}

static void step(uint16_t a, uint16_t b) {
    uint16_t pads[4] = {a,b};
    for (unsigned n = 0; n < 3; ++n) rnr_race_tick(&r,&g,pads,&ev);
}

static RnrRaceObject *line(void) {
    for (unsigned k = 0; k < RNR_OBJECT_SLOTS; ++k)
        if (r.objects[k].kind == RNR_HOOK) return &r.objects[k];
    return NULL;
}

static void latch(unsigned shooter, unsigned gas) {
    CHECK(rnr_hook_aim(&r,&g,shooter));
    step((uint16_t)(gas | (shooter ? 0 : RACE_Y)),(uint16_t)(gas | (shooter ? RACE_Y : 0)));
    CHECK(ev.hook == (1u << shooter) && !ev.forward && ev.fire && !ev.latch);
    CHECK(line() && line()->target >= 4 && r.cars[shooter].charges[0] == 1);
    for (unsigned n = 0; n < 22 && !ev.latch; ++n) step((uint16_t)gas,(uint16_t)gas);
    CHECK(ev.latch == (1u << shooter) && line() && line()->target == 1-shooter);
    CHECK(!rnr_hook_ready(&r,0) && !rnr_hook_ready(&r,1));
}

static void impact(unsigned shooter, uint16_t gas) {
    unsigned target = 1-shooter;
    int x = r.cars[shooter].vehicle.x, y = r.cars[target].vehicle.x;
    for (unsigned n = 0; n < 48 && line(); ++n) step(gas,gas);
    CHECK(ev.crash == 3 && !line());
    CHECK(r.cars[shooter].vehicle.x > x && r.cars[target].vehicle.x < y);
    CHECK(r.cars[shooter].vehicle.vx > 0 && r.cars[shooter].vehicle.vy > 0);
    if (r.cars[target].hp) CHECK(r.cars[target].vehicle.vx < 0 && r.cars[target].vehicle.vy < 0);
    CHECK(r.cars[shooter].hp == 8 && r.cars[target].hp < 8);
}

static void pull_and_replay(void) {
    straight(220);
    latch(0,0);
    CHECK(rnr_hook_contact(&r,0,2) == 4 && line());
    step(RACE_Y,RACE_Y);
    CHECK(!ev.hook && !ev.latch && r.cars[0].charges[0] == 1 && r.cars[1].charges[0] == 2);
    RnrRace saved = r;
    impact(0,0);
    CHECK(!ev.knockout && !r.cars[0].bonus);
    RnrRace end = r;
    r = saved;
    impact(0,0);
    CHECK(!memcmp(&r,&end,sizeof r));

    straight(160);
    RnrRaceCar swap = r.cars[0];
    r.cars[0] = r.cars[1];
    r.cars[1] = swap;
    r.cars[0].hp = 1;
    for (unsigned i = 0; i < 2; ++i) {
        RnrVehicle *v = &r.cars[i].vehicle;
        v->vx = v->vy = 22;
        v->speed = 32;
    }
    latch(1,RACE_GAS);
    impact(1,RACE_GAS);
    CHECK(ev.knockout == 2 && ev.wreck == 1 && r.cars[1].bonus == 1000);
    step(0,0);
    CHECK(!ev.knockout && r.cars[1].bonus == 1000);
}

static void targeting(void) {
    straight(200);
    r.cars[2].laps = r.cars[3].laps = 3;
    r.cars[2].vehicle = position(108,0);
    r.cars[3].vehicle = position(54,26);
    step(RACE_Y,0);
    for (unsigned n = 0; n < 20 && !ev.latch; ++n) step(0,0);
    CHECK(line() && line()->target == 2);
    for (unsigned scenario = 0; scenario < 5; ++scenario) {
        straight(200);
        if (scenario == 0) r.cars[1].vehicle = position(-32,0);
        if (scenario == 1) r.cars[1].vehicle = position(96,24);
        if (scenario == 2) r.cars[1].vehicle = position(290,0);
        if (scenario == 3) r.cars[1].invincible = 50;
        if (scenario == 4) g.grid[16] = 23;
        CHECK(!rnr_hook_aim(&r,&g,0));
        step(RACE_Y,0);
        for (unsigned n = 0; n < 24; ++n) {
            step(RACE_Y,0);
            CHECK(!ev.latch && !ev.hook);
        }
        CHECK(!line() && r.cars[0].charges[0] == 1);
    }
}

static void release(void) {
    straight(180);
    latch(0,0);
    step(0,RACE_X);
    CHECK(ev.jump == 2 && !line() && !ev.crash);
    straight(180);
    latch(0,0);
    r.cars[1].hp = 0;
    step(0,0);
    CHECK(!line() && !ev.knockout && !r.cars[0].bonus);
    straight(180);
    latch(0,0);
    step(0,RACE_START);
    step(0,RACE_RIGHT);
    step(0,RACE_START);
    CHECK(!line() && r.retired == 2);
}

static void coast_and_bumps(void) {
    /* A coasting shooter can briefly stretch the line past firing
       range before the winch overcomes the other car's acceleration. */
    straight(246);
    step(RACE_Y,0);
    for (int n = 0; n < 22 && !ev.latch; ++n) step(0,0);
    CHECK(ev.latch && line());
    g.cars[1].handling.base_speed = 48;
    r.cars[1].vehicle.vx = r.cars[1].vehicle.vy = 33;
    r.cars[1].vehicle.speed = 47;
    step(0,RACE_GAS);
    CHECK(r.cars[1].vehicle.x-r.cars[0].vehicle.x > 249*256);
    CHECK(line() && !ev.snap);
    impact(0,0);

    /* A crest launches either car naturally. Lifting the gas or
       passing a gap under the taut cable must not cancel the pull. */
    for (int seat = 0; seat < 2; ++seat) {
        straight(210);
        latch(0,RACE_GAS);
        r.cars[seat].vz = 12;
        g.grid[16] = 23;
        step(0,RACE_GAS);
        CHECK(r.cars[seat].air && !ev.jump && line() && !ev.snap);
        g.grid[16] = 4;
        step(0,0);
        CHECK(line() && !ev.crash);
        impact(0,0);
    }
}

/* Approach from the left, turn down in tile 8, then follow the vertical
   straight. Heading 24 points along the chord between the two legs. */
static void bend(int side, int ahead) {
    straight(180);
    g.grid[16] = 8;
    g.selectors[4] = 3;
    g.mirror_y[4] = 1;
    g.exits[1] = 9;
    g.selectors[1] = 17;
    g.grid[16*9] = g.grid[16*17] = 5;
    g.exits[9] = 17;
    g.markers[1] = 9;
    g.markers[2] = 17;
    r.cars[0].vehicle = position(0,side);
    r.cars[1].vehicle = position(ahead,ahead+side);
    r.cars[0].vehicle.heading = 24;
    r.cars[1].vehicle.heading = 20;
    rnr_motion_init(&r,&g);
    CHECK(r.cars[0].road.cell == 0 && r.cars[1].road.cell == 9);
}

static void grinding(void) {
    bend(10,66);
    g.exits[1] = 2;
    CHECK(!rnr_hook_aim(&r,&g,0));
    step(RACE_Y,0);
    for (int i = 0; i < 22; ++i) {
        step(0,0);
        CHECK(!ev.latch);
    }
    CHECK(!line());
    bend(10,66);
    latch(0,0);
    for (int n = 0; n < 12 && line() && !line()->scraping; ++n) step(0,0);
    CHECK(line() && line()->scraping == 3 && !line()->phase);
    CHECK(abs(r.cars[0].vehicle.vy) < 30 && abs(r.cars[1].vehicle.vy) < 16);
    CHECK(!r.cars[0].cooldown && !r.cars[1].cooldown);
    for (int n = 0; n < 10 && line() && !line()->phase; ++n) step(0,0);
    CHECK(line() && line()->phase == 1);
    RnrRace pinned = r;
    for (int n = 1; n < RNR_HOOK_BREAK; ++n) {
        CHECK(line() && line()->phase == n);
        CHECK(rnr_motion_clear(&g,r.cars[0].road) && rnr_motion_clear(&g,r.cars[1].road));
        step(0,0);
    }
    CHECK(ev.snap == 1 && !line() && !ev.hit && !ev.knockout && !r.cars[0].bonus);
    CHECK(!r.cars[0].credit && !r.cars[0].fall && !r.cars[1].fall);
    r = pinned;
    step(0,RACE_X);
    CHECK(ev.jump == 2 && !line() && !ev.snap);

    /* A shallower angle slides around the inside edge into a real crash. */
    bend(-10,80);
    latch(0,0);
    int scraped = 0;
    for (int n = 0; n < 40 && line(); ++n) {
        scraped |= line()->scraping;
        step(0,0);
    }
    CHECK(scraped == 3 && !line() && ev.crash == 3 && !ev.snap);
    CHECK(r.cars[0].cooldown && r.cars[1].cooldown);
}

static void jet_corner(void) {
    for (int assisted = 0; assisted <= 1; ++assisted) {
        bend(10,66);
        /* Two missed checkpoints. Only assisted rules may award them. */
        g.markers[1] = 2;
        g.markers[2] = 9;
        g.markers[3] = 17;
        g.jet_skips = assisted ? 2 : 0;
        latch(0,0);
        for (int n = 0; n < 9; ++n) step(0,0);
        CHECK(line() && line()->phase && line()->scraping == 3);
        step(RACE_X,0);
        CHECK(line() && ev.jump == 1 && r.cars[0].charges[2] == 1);
        int crossed = 0;
        for (int n = 0; n < 16 && line() && r.cars[0].road.cell != 9; ++n) {
            step(0,0);
            CHECK(r.cars[0].air && !r.cars[0].fall);
            if (r.cars[0].road.tile == 23) crossed = 1;
        }
        CHECK(crossed && line() && r.cars[0].road.cell == 9 && !line()->phase);
        CHECK(r.cars[0].credit == (assisted ? 3 : 0));
        RnrRace jump = r, result;
        for (int run = 0; run < 2; ++run) {
            r = jump;
            for (int n = 0; n < 32 && line(); ++n) step(0,0);
            CHECK(!line() && !ev.crash && !ev.snap && !r.cars[0].cooldown);
            CHECK(r.cars[0].air && r.cars[0].vehicle.vy > 0);
            for (int n = 0; n < 32 && r.cars[0].air; ++n) {
                int y = r.cars[0].vehicle.y;
                step(0,0);
                CHECK(r.cars[0].vehicle.y > y && !line() && !ev.crash && !ev.snap);
            }
            CHECK(!r.cars[0].air && !r.cars[0].fall && r.cars[0].road.cell == 17);
            CHECK(r.cars[0].vehicle.y > r.cars[1].vehicle.y && !r.cars[0].bonus);
            if (!run) result = r;
            else CHECK(!memcmp(&result,&r,sizeof r));
        }
    }
}

int main(void) {
    pull_and_replay();
    targeting();
    release();
    coast_and_bumps();
    grinding();
    jet_corner();
    puts("grappling hook passed");
    return 0;
}
