/* A straight with traffic. All four travel directions use the same
   spacing in road coordinates and the same Warrior driving profile. */
#include "rnr_events10.h"
#include "rnr_equipment.h"
#include "rnr_lap.h"
#include "rnr_motion10.h"
#include "rnr_respawn.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define CHECK(cond) do { if (!(cond)) { \
    fprintf(stderr,"warrior line %d: %s\n",__LINE__,#cond); exit(EXIT_FAILURE); \
} } while (0)

static RnrGrid g;
static RnrRace r;
static const uint16_t idle[4] = {0};

static RnrRaceCar *setup(int step) {
    memset(&g,0,sizeof g);
    CHECK(rnr_damage_table(g.damage,NULL,0));
    memset(&r,0,sizeof r);
    g.refined = 1;
    g.gravity = 4;
    g.difficulty = 2;
    g.selectors[0] = 16;
    g.selectors[1] = 17;
    int horizontal = step == 1 || step == -1;
    int dx = step == 1 || step == -8 ? 1 : -1;
    int dy = step > 0 ? 1 : -1;
    for (int k = 0; k < 64; ++k) {
        g.grid[16*k] = (uint8_t)(horizontal ? 4 : 5);
        g.exits[k] = (uint8_t)(k+step);
    }
    r.humans = 1;
    r.random = 4;
    r.phase = RACE_GREEN;
    for (unsigned i = 0; i < 2; ++i) {
        RnrRaceCar *c = &r.cars[i];
        g.cars[i].handling = (RnrHandling){
            .base_speed=32,.grip=224,.acceleration=156,.drag=-3,.damping=3,.road_level=4
        };
        g.cars[i].shocks = 32;
        g.cars[i].equipment[2] = 7;
        c->hp = 6;
        c->laps = 1;
        c->place = 8;
        c->charges[2] = 7;
        c->vehicle = (RnrVehicle){
            .x=(521 + (i ? 0 : 40*dx))*256, .y=(28 + (i ? 0 : 20*dy))*256,
            .heading=(uint8_t)(step == 1 ? 28 : step == -1 ? 12 : step == 8 ? 20 : 4),
            .speed=(int8_t)(i ? 32 : 8), .vx=(int8_t)((i ? 23 : 6)*dx),
            .vy=(int8_t)((i ? 23 : 6)*dy)
        };
    }
    rnr_motion_init(&r,&g);
    CHECK(r.cars[1].road.cell == 27 && r.cars[1].next == 27+step);
    return &r.cars[1];
}

static RnrRaceEvents choose(void) {
    RnrRaceEvents e = {0};
    rnr_events_tick(&r,&g,idle,&e);
    return e;
}

static void pass(int step) {
    RnrRaceCar *c = setup(step);
    RnrRace saved = r;
    CHECK(rnr_motion_jump_clear(&r,&g,1,0));
    CHECK(!memcmp(&saved,&r,sizeof r));
    CHECK(choose().jump == 2);
    CHECK(c->air && c->jet && c->charges[2] == 6);
    RnrRace run = r;
    for (int replay = 0; replay < 2; ++replay) {
        unsigned air = 0;
        for (int t = 0; t < 90; ++t) {
            RnrRaceEvents e;
            rnr_race_tick(&r,&g,idle,&e);
            CHECK(!e.jump && !c->fall && !c->wreck);
            air += c->air;
        }
        CHECK(air && !c->air && !c->jet && c->charges[2] == 6);
        if (replay) CHECK(!memcmp(&saved,&r,sizeof r));
        else { saved = r; r = run; }
    }
}

static void unsafe(void) {
    RnrRaceCar *c = setup(1);
    c->vehicle.speed = c->vehicle.vx = c->vehicle.vy = 0;
    for (int t = 0; t < 80; ++t) CHECK(!choose().jump);
    CHECK(c->charges[2] == 7);
    c = setup(1);
    c->vehicle.slip = 10;
    CHECK(!choose().jump);
    c = setup(1);
    c->vehicle.vy = 12;
    CHECK(!choose().jump);
    c = setup(1);
    c->vehicle.heading = 26;
    CHECK(!choose().jump);
    c = setup(1);
    g.grid[16*c->next] = RNR_FALL_TILE;
    CHECK(!choose().jump);
    c = setup(1);
    g.exits[c->next] = (uint8_t)(c->next+8);
    CHECK(!choose().jump);
    c = setup(1);
    g.grid[16*c->next+14] = 2;
    CHECK(!choose().jump);
    c = setup(1);
    r.cars[0].vehicle.vx = r.cars[0].vehicle.vy = 22;
    CHECK(!choose().jump);
    c = setup(1);
    r.cars[0].laps = 0;
    CHECK(!choose().jump);
    /* A human may deliberately jump into the same gap. */
    r.humans = 2;
    g.grid[16*c->next] = RNR_FALL_TILE;
    RnrRaceEvents e = {0};
    uint16_t pad[4] = {0,RACE_X};
    rnr_events_tick(&r,&g,pad,&e);
    CHECK(e.jump == 2 && c->charges[2] == 6);
}

static void evade(void) {
    RnrRaceCar *c = setup(1);
    r.cars[0].laps = 0;
    r.objects[0] = (RnrRaceObject){.kind=1,.owner=0,.life=12,
        .x=c->vehicle.x-32*256,.y=c->vehicle.y-8*256,.vx=4500,.vy=2250};
    CHECK(choose().jump == 2);
    CHECK(c->air && c->charges[2] == 6);
}

static void mixed_loadouts(void) {
    /* Jets win a safe pass even with Nitro installed. */
    RnrRaceCar *c = setup(1);
    memcpy(g.cars[1].equipment,(uint8_t[]){7,6,3},3);
    c->charges[0] = c->charges[1] = 1;
    RnrRaceEvents e = choose();
    CHECK(e.jump == 2 && !e.boost && !c->charges[0] && c->charges[1] == 1);

    /* With no traffic the Family Dirt Devil can still choose Nitro on A. */
    c = setup(1);
    memcpy(g.cars[1].equipment,(uint8_t[]){3,6,7},3);
    c->charges[0] = c->charges[1] = 1;
    r.cars[0].laps = 0;
    r.random = 3;
    RnrRace saved = r;
    e = choose();
    CHECK(e.boost == 2 && !e.jump && !e.fire && !c->charges[1] && c->charges[2] == 7);
    RnrRace end = r;
    r = saved;
    CHECK(choose().boost == 2 && !memcmp(&end,&r,sizeof r));

    /* Forward shots can use X after the other launchers run dry. */
    c = setup(1);
    memcpy(g.cars[1].equipment,(uint8_t[]){1,4,3},3);
    r.cars[0].road.u = (uint8_t)(c->road.u + 60);
    r.random = 17;
    e = choose();
    CHECK(e.forward == 2 && !e.boost && r.objects[0].kind == 3 && c->charges[2] == 6);

    /* A following car triggers a rear attack on Y, never a forward shot. */
    c = setup(1);
    memcpy(g.cars[1].equipment,(uint8_t[]){2,3,1},3);
    c->charges[0] = 1;
    c->road.u = 95;
    r.cars[0].road.u = 38;
    r.cars[0].road.v = c->road.v;
    r.random = 17;
    e = choose();
    CHECK(e.oil == 2 && !e.forward && !c->charges[0] && c->charges[2] == 7);
}

static void gun_burst(void) {
    RnrRaceCar *c = setup(1);
    memcpy(g.cars[1].equipment,(uint8_t[]){1,4,RNR_MINIGUN},3);
    r.cars[0].road.u = (uint8_t)(c->road.u + 60);
    r.random = 17;
    CHECK(choose().minigun == 2 && c->charges[2] == 6 && c->gun_burst == 2);
    const uint32_t seed = r.random;
    for (unsigned t=1;t<=6;++t) {
        RnrRaceEvents e = choose();
        CHECK(e.minigun == (t % 3 ? 0 : 2));
        CHECK(r.random == seed);
    }
    CHECK(!c->gun_burst && c->charges[2] == 4);
    /* Priority and aim gates are reevaluated before each subsequent round. */
    for (int t=0;t<3;++t) CHECK(!choose().fire);
    r.random = 17;
    CHECK(choose().minigun == 2 && c->gun_burst == 2);
    r.cars[0].invincible = 16;
    for (int t=0;t<4;++t) CHECK(!choose().fire);
    CHECK(c->charges[2] == 3 && !c->gun_burst);
}

static void pursuer(int step) {
    RnrRaceCar *c = setup(step), *other = r.cars;
    memcpy(g.cars[1].equipment,(uint8_t[]){3,6,RNR_DYNAMITE},3);
    r.random = 17;
    CHECK(!choose().fire && c->charges[2] == 7);
    c->road.u = other->road.u = 95;
    c->road.v = other->road.v = 95;
    if (step == 1 || step == -1) other->road.u -= step*57;
    else other->road.v -= (step/8)*57;
    other->invincible = 2;
    CHECK(!choose().fire && r.random == 17);
    RnrRaceEvents e = choose();
    CHECK(e.rear == 2 && !e.forward && !e.detonate && c->charges[2] == 6);
    CHECK(r.objects[0].kind == RNR_DYNAMITE_STICK && r.objects[0].owner == 1);
}

static void coast(void) {
    RnrRaceCar *c = setup(1);
    c->laps = 0;
    c->place = 1;
    c->bonus = 9000;
    c->credit = 40;
    int32_t x = c->vehicle.x;
    for (int n = 0; n < 16; ++n) {
        rnr_motion_coast(&r,&g,1);
        CHECK(c->vehicle.speed == 30-2*n);
    }
    CHECK(c->vehicle.x > x && !c->vehicle.vx && !c->vehicle.vy);
    CHECK(!c->laps && c->place == 1 && c->bonus == 9000 && c->credit == 40 && c->hp == 6);
    RnrRaceCar stopped = *c;
    rnr_motion_coast(&r,&g,1);
    CHECK(!memcmp(&stopped,c,sizeof stopped));
    c = setup(1);
    c->laps = 0;
    c->place = 3;
    r.retired = 2;
    rnr_motion_coast(&r,&g,1);
    CHECK(c->vehicle.x == x);
    r.retired = 0;
    c->vehicle.vx = c->vehicle.vy = 34;
    c->vehicle.speed = 48;
    g.grid[16*c->next] = RNR_FALL_TILE;
    for (int t = 0; t < 30; ++t) rnr_motion_coast(&r,&g,1);
    CHECK(!c->vehicle.speed && !c->fall && !c->wreck && c->road.cell == 27);
}

static void finish(void) {
    RnrRaceCar *bot = setup(1), *human = r.cars;
    g.grid[16*27] = 21;
    g.selectors[17] = 3;
    g.markers[0] = 28;
    g.markers[1] = RNR_LAP_END;
    human->vehicle = bot->vehicle;
    bot->vehicle.x -= 32*256;
    bot->vehicle.y -= 16*256;
    human->cursor = bot->cursor = RNR_LAP_READY;
    r.cars[2].place = 2;
    r.cars[3].place = 3;
    r.retired = 12;
    rnr_motion_init(&r,&g);
    RnrRaceEvents e;
    for (int t = 0; t < 3; ++t) rnr_race_tick(&r,&g,idle,&e);
    CHECK(e.finish == 1 && human->place == 0 && bot->laps && human->vehicle.speed);
    CHECK(r.phase == RACE_FINISH && r.countdown == 35);
    RnrRace saved = r, after;
    for (int replay = 0; replay < 2; ++replay) {
        r = saved;
        unsigned crossings = 0;
        for (int t = 0; t < 105; ++t) {
            CHECK(r.phase == RACE_FINISH);
            rnr_race_tick(&r,&g,idle,&e);
            if (e.finish) { CHECK(e.finish == 2); ++crossings; }
        }
        CHECK(crossings == 1 && r.phase == RACE_PODIUM && r.finished == 2);
        CHECK(human->place == 0 && bot->place == 1 && !human->vehicle.speed && !bot->vehicle.speed);
        CHECK(human->vehicle.x > saved.cars[0].vehicle.x && bot->vehicle.x > saved.cars[1].vehicle.x);
        if (replay) CHECK(!memcmp(&after,&r,sizeof r));
        else after = r;
    }
}

int main(void) {
    pass(1); pass(-1); pass(8); pass(-8);
    unsafe();
    evade();
    mixed_loadouts();
    gun_burst();
    pursuer(1); pursuer(-1); pursuer(8); pursuer(-8);
    coast();
    finish();
    return 0;
}
