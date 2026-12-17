#include "rnr_events10.h"
#include "rnr_motion10.h"
#include "rnr_damage.h"
#include "rnr_pickup.h"
#include "rnr_respawn.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define CHECK(cond) do { if (!(cond)) { \
    fprintf(stderr,"events line %d: %s\n",__LINE__,#cond); exit(EXIT_FAILURE); \
} } while (0)

static RnrGrid g;
static RnrRace r;
static RnrRaceEvents e;

static RnrRaceCar *setup(unsigned seats) {
    memset(&g,0,sizeof(g));
    memset(&r,0,sizeof(r));
    memset(&e,0,sizeof(e));
    r.humans = (uint8_t)seats;
    r.random = 2763;
    g.pickup_offset = 100;
    g.selectors[0] = 16;
    g.grid[58*16] = 4;
    g.exits[58] = 57;
    for (unsigned i = 0; i < seats; ++i) {
        g.cars[i] = (RnrGridCar){.hp=6,.model=2,.equipment={1,0,6},.charges={3,3,3}};
        RnrRaceCar *c = &r.cars[i];
        c->vehicle = (RnrVehicle){.x=48*256,.y=176*256,.heading=12};
        c->hp = 6;
        c->laps = 3;
        memcpy(c->charges,g.cars[i].charges,3);
    }
    rnr_motion_init(&r,&g);
    CHECK(r.cars[0].road.cell == 58 && r.cars[0].road.u == 110 && r.cars[0].road.v == 97);
    return r.cars;
}

/* Isolate the event pass, using the same edge and timer boundaries as the clock. */
static void step(uint16_t first) {
    uint16_t pads[4] = {first};
    memset(&e,0,sizeof(e));
    rnr_events_tick(&r,&g,pads,&e);
    r.cars[0].last_pad = first;
    memset(r.pressed,0,sizeof(r.pressed));
    ++r.tick;
}

static void wait_ticks(unsigned n) {
    while (n--) step(0);
}

static void pickups(void) {
    RnrRaceCar *c = setup(1);
    g.item_count = 2;
    g.items[0] = (RnrRaceItem){.col=70,.row=66,.tile=RNR_TILE_CHARGE};
    g.items[1] = (RnrRaceItem){.col=72,.row=66,.tile=RNR_TILE_MONEY};
    g.cars[0].ability = 1;
    c->hp = 2;
    c->charges[0] = 7;
    c->height = 17*256;
    step(0);
    CHECK(!e.pickup && !r.taken[0] && !r.taken[1]);
    c->height = 16*256;
    step(0);
    CHECK(e.pickup == 1 && !r.taken[0] && r.taken[1] && c->pickup == RNR_TILE_MONEY);
    CHECK(c->hp == 4 && c->bonus == 1000 && c->pickup_time == 20 && !e.knockout);
    step(0);
    CHECK(e.pickup == 1 && r.taken[0] && c->hp == 6 && c->bonus == 1000);
    CHECK(c->charges[0] == 7 && c->charges[1] == 4 && c->charges[2] == 4);
    wait_ticks(20);
    CHECK(!e.pickup && !c->pickup && !c->pickup_time);

    c = setup(4);
    g.item_count = 1;
    g.items[0] = (RnrRaceItem){.col=71,.row=66,.tile=RNR_TILE_REPAIR};
    g.cars[2].ability = 2;
    g.cars[2].hp = 12;
    c[0].height = c[1].height = 17*256;
    c[2].hp = c[3].hp = 1;
    c[2].charges[2] = 2;
    step(0);
    CHECK(e.pickup == 4 && c[2].hp == 12 && c[2].charges[2] == 3 && c[3].hp == 1);
    r.humans = 2;
    r.taken[0] = 0;
    c[2].hp = c[2].charges[2] = 1;
    step(0);
    CHECK(!e.pickup && c[2].hp == 12 && c[2].charges[2] == 1);
}

static void held_oil(void) {
    for (unsigned model = 2; model <= 3; ++model) {
        RnrRaceCar *c = setup(1);
        g.cars[0].model = (uint8_t)model;
        g.cars[0].equipment[1] = 2;
        c->charges[1] = 4;
        step(RACE_A);
        CHECK(e.oil == 1 && !e.forward && c->charges[1] == 3 && c->rear_delay == 2);
        CHECK(r.drops[0].col == 72 && r.drops[0].row == 66);
        c->vehicle.x += 4*256;
        step(RACE_A);
        CHECK(!e.fire && c->rear_delay == 1);
        step(RACE_A);
        CHECK(e.oil && c->charges[1] == 2 && r.drops[1].col == 74);
        for (int t=0; t<5; ++t) step(RACE_A);
        CHECK(!e.fire && !c->rear_delay && c->charges[1] == 2);
        c->vehicle.x -= 8*256;
        step(RACE_A);
        CHECK(e.oil && c->charges[1] == 1 && r.drops[2].col == 70);
        c->vehicle.x -= 16*256;
        wait_ticks(4);
        CHECK(c->charges[1] == 1 && !r.drops[3].tile);
        step(RACE_A);
        CHECK(!c->charges[1] && e.oil && !e.knockout);
    }
    RnrRaceCar *c = setup(1);
    g.cars[0].equipment[1] = 2;
    g.oil_blocked[66][9] = 3;
    step(RACE_A);
    CHECK(!e.fire && !c->rear_delay && c->charges[1] == 3);
    c->vehicle.x += 8*256;
    step(RACE_A);
    CHECK(e.oil && c->charges[1] == 2);

    /* Mines and scatter still need distinct presses. */
    for (int gear=0; gear<=5; gear+=5) {
        c = setup(1);
        g.cars[0].equipment[1] = (uint8_t)gear;
        step(RACE_A);
        CHECK(e.fire && !e.oil);
        c->vehicle.x += 60*256;
        for (int t=0; t<6; ++t) step(RACE_A);
        CHECK(c->charges[1] == 2);
    }
}

static void hazards(void) {
    RnrRaceCar *c = setup(2);
    step(RACE_A);
    CHECK(e.fire == 1 && !e.forward && c->charges[1] == 2 && r.drops[0].tile == RNR_TILE_HAZARD);
    CHECK(r.drops[0].cell == 58 && r.drops[0].u == 110 && r.drops[0].v == 97);
    step(0);
    CHECK(e.hit == 2 && !e.mine && !r.drops[0].tile && c->hp == 6 && c[1].hp == 4 && c[1].air);

    c = setup(2);
    c[1].hp = 1;
    step(RACE_A);
    step(0);
    CHECK(e.wreck == 2 && e.mine == 2 && !e.hammered && !e.knockout && !c->bonus);

    c = setup(1);
    g.cars[0].equipment[1] = 2;
    c->vehicle.speed = 10;
    step(RACE_A);
    CHECK(e.fire && !e.forward && !e.spin);
    wait_ticks(4);
    step(RACE_A);
    CHECK(!e.fire && c->charges[1] == 2 && !c->vehicle.slip);
    wait_ticks(15);
    CHECK(c->vehicle.slip && r.drops[0].tile == RNR_TILE_OIL);
    CHECK(c->vehicle.heading == 11 || c->vehicle.heading == 13);

    c = setup(1);
    g.grid[58*16+14] = 2;
    g.grid[58*16+15] = 1;
    c->vehicle.speed = 10;
    step(0);
    CHECK(e.spin == 1 && !e.warp);
    step(0);
    CHECK(!e.spin);
    g.grid[58*16+15] = 3;
    step(0);
    CHECK(e.warp == 1 && !e.boost);
    g.grid[58*16+15] = 7;
    step(0);
    CHECK(e.hit == 1 && c->hp == 5);
    wait_ticks(2);
    CHECK(!e.hit && c->hp == 5);
    step(0);
    CHECK(e.hit == 1 && c->hp == 4);
    c->invincible = 10;
    wait_ticks(5);
    CHECK(c->hp == 4);
}

static void effects(void) {
    RnrRaceCar *c = setup(4);
    r.pressed[1] = r.pressed[3] = RACE_X;
    g.cars[3].equipment[2] = 7;
    step(RACE_X);
    CHECK(!e.forward && !e.warp && e.boost == 3 && e.jump == 8 && c->boost == 20 && c[3].jet && c[3].air);
    CHECK(c[3].vz == 32 && c[3].height == 13*256+127);
    for (unsigned i = 0; i < 21; ++i) step(RACE_X);
    CHECK(!c->boost && c->charges[2] == 2 && c[1].charges[2] == 2);
    r.pressed[0] = RACE_X;
    step(RACE_X);
    CHECK(e.boost == 1 && c->charges[2] == 1);

    c = setup(1);
    for (unsigned i = 0; i < RNR_OBJECT_SLOTS; ++i) {
        r.objects[i].kind = 11;
        r.objects[i].life = 10;
    }
    step(RACE_Y);
    CHECK(!e.fire && !e.forward && c->charges[0] == 3 && !c->item_delay);

    c = setup(1);
    g.cars[0].equipment[1] = 5;
    step(RACE_A);
    CHECK(e.fire && !e.forward);
    CHECK(r.objects[0].x == 65*256 && r.objects[0].y == 186*256);
    c->vehicle.x += 100*256;
    wait_ticks(10);
    CHECK(r.objects[0].owner == 255);
    wait_ticks(10);
    CHECK(r.objects[0].life == 20 && !r.objects[4].kind);
    for (unsigned i = 1; i <= 3; ++i)
        CHECK(r.objects[i].life == 19 && r.objects[i].x == r.objects[0].x);
    step(0);
    CHECK(r.objects[1].y == 186*256-500 && r.objects[2].x == 65*256-346);
    wait_ticks(23);
    for (unsigned i = 0; i < 4; ++i) CHECK(!r.objects[i].kind);
}

static void flexible_equipment(void) {
    const uint16_t button[3] = {RACE_Y,RACE_A,RACE_X};
    for (unsigned s = 0; s < 3; ++s) {
        for (unsigned id = 0; id < 8; ++id) {
            RnrRaceCar *c = setup(1);
            for (unsigned j = 0; j < 3; ++j)
                g.cars[0].equipment[(s+j)%3] = (uint8_t)((id+j)%8);
            step(button[s]);
            for (unsigned j = 0; j < 3; ++j) CHECK(c->charges[j] == (s == j ? 2 : 3));
            CHECK(e.fire == (id < 6) && e.forward == (id == 1 || id == 3 || id == 4));
            CHECK(e.oil == (id == 2) && e.boost == (id == 6) && e.jump == (id == 7));
            if (id == 0 || id == 2) {
                CHECK(r.drops[0].tile == (id == 0 ? RNR_TILE_HAZARD : RNR_TILE_OIL));
                c->vehicle.x += 4*256;
                for (unsigned n = 0; n < 4; ++n) step(button[s]);
                CHECK(c->charges[s] == (id == 2 ? 1 : 2));
            } else if (id < 6) CHECK(r.objects[0].kind == id);
        }
    }

    /* Family Dirt Devil. Weapons, Nitro and Jump Jets can all start in
       one update. Neither a hold nor a second midair tap spends more. */
    RnrRaceCar *c = setup(1);
    memcpy(g.cars[0].equipment,(uint8_t[]){3,6,7},3);
    step(RACE_Y | RACE_A | RACE_X);
    CHECK(e.forward && r.objects[0].kind == 3 && e.boost && e.jump && !e.oil);
    CHECK(c->charges[0] == 2 && c->charges[1] == 2 && c->charges[2] == 2);
    CHECK(c->boost == 20 && c->jet && c->air);
    step(RACE_A | RACE_X);
    CHECK(!e.jump && !e.boost && c->boost == 19);
    step(0);
    step(RACE_A | RACE_X);
    CHECK(!e.jump && !e.boost && c->charges[1] == 2 && c->charges[2] == 2);

    /* Hitting Jets at any point in the burst keeps the remaining time.
       Pressing Nitro again alongside it must not reset the timer. */
    for (unsigned delay = 1; delay <= 20; ++delay) {
        c = setup(1);
        memcpy(g.cars[0].equipment,(uint8_t[]){3,6,7},3);
        step(RACE_A);
        CHECK(e.boost && !e.jump && c->boost == 20);
        wait_ticks(delay-1);
        step(delay==20 ? RACE_X : RACE_A | RACE_X);
        CHECK(e.jump && !e.boost && c->jet && c->air && c->boost == 20-delay);
        CHECK(c->charges[1] == 2 && c->charges[2] == 2);
    }
    /* After the first burst expires, a new press in flight can start
       another. Even a simultaneous Jets tap cannot launch twice. */
    uint16_t height = c->height;
    step(RACE_A | RACE_X);
    CHECK(e.boost && !e.jump && c->boost == 20 && c->height == height);
    CHECK(c->charges[1] == 1 && c->charges[2] == 2);

    /* A ramp has no jet credit. The car can still boost while falling
       toward the road without gaining height or a checkpoint skip. */
    c = setup(1);
    c->air = 1;
    c->vz = (uint8_t)-8;
    c->height = 10*256;
    step(RACE_X);
    CHECK(e.boost == 1 && c->boost == 20 && c->charges[2] == 2);
    CHECK(c->air && !c->jet && c->height == 10*256 && c->vz == (uint8_t)-8);
    for (unsigned t = 0; t < 21; ++t) step(RACE_X);
    CHECK(!c->boost && c->charges[2] == 2);

    /* A ground weapon on X must still deploy before a jump on Y. */
    c = setup(1);
    memcpy(g.cars[0].equipment,(uint8_t[]){7,6,0},3);
    step(RACE_Y | RACE_A | RACE_X);
    CHECK(e.jump && e.boost && e.fire && r.drops[0].tile == RNR_TILE_HAZARD);
    CHECK(c->charges[0] == 2 && c->charges[1] == 2 && c->charges[2] == 2);

    /* Multiple front weapons share their firing delay, not ammo. Reserve
       still refills the X slot even when all three are weapons. */
    c = setup(1);
    memcpy(g.cars[0].equipment,(uint8_t[]){1,3,4},3);
    step(RACE_A | RACE_X);
    CHECK(e.forward && c->charges[1] == 2 && c->charges[2] == 3);
    wait_ticks(4);
    step(RACE_X);
    CHECK(e.forward && c->charges[2] == 2);
    g.cars[0].ability = 2;
    g.item_count = 1;
    g.items[0] = (RnrRaceItem){.col=72,.row=66,.tile=RNR_TILE_MONEY};
    step(0);
    CHECK(e.pickup && c->charges[1] == 2 && c->charges[2] == 3);
}

static void recovery(void) {
    RnrRaceCar *c = setup(2);
    c[1].hp = 2;
    c[1].vehicle.x = 20*256;
    c[1].vehicle.y = 164*256;
    step(RACE_Y);
    CHECK(e.fire == 1 && e.forward == 1 && r.objects[0].x == 44*256 && r.objects[0].y == 183*256);
    CHECK(!e.knockout);
    CHECK(r.objects[0].vx == -4078 && r.objects[0].vy == -1901);
    step(0);
    CHECK(e.wreck == 2 && e.hit == 2 && e.knockout == 1 && c->bonus == 1000 && c[1].wreck == RNR_WRECK_TICKS);
    CHECK(r.objects[0].size == 32 && r.objects[0].tile == 192 && r.objects[4].kind);
    wait_ticks(RNR_WRECK_TICKS+RNR_WRECK_DELAY-1);
    CHECK(e.return_car == 2 && c[1].hp == 6 && c[1].invincible && c[1].laps == 3);
    CHECK(c[1].vehicle.x == c[1].safe_x && c->bonus == 1000 && !e.knockout);

    c = setup(1);
    c->fall = RNR_FALL_TICKS;
    c->vehicle.x += 129*256;
    c->vehicle.y -= 80*256;
    c->vehicle.vx = -9;
    int32_t landing_x = c->vehicle.x;
    step(RACE_X);
    CHECK(!e.boost && !c->boost && c->charges[2] == 3);
    CHECK(c->fall == RNR_FALL_TICKS && c->vehicle.x == landing_x);
    wait_ticks(RNR_FALL_TICKS-1);
    CHECK(c->hp && c->fall == 1 && !c->returning && !e.wreck);
    step(0);
    CHECK(!c->hp && !c->returning && c->wreck == RNR_WRECK_TICKS && e.wreck == 1);
    CHECK(!e.knockout && !c->bonus && r.objects[3].kind);
    wait_ticks(RNR_WRECK_TICKS);
    CHECK(c->returning && !c->wreck && !e.wreck);
    for (unsigned n = 0; n < 60 && !c->hp; ++n) step(0);
    CHECK(e.return_car == 1 && c->hp == 6 && c->air && c->vz == RNR_RETURN_LIFT);
    CHECK(c->vehicle.x == c->safe_x && c->vehicle.y == c->safe_y && c->next == 57);
}

static void credit(void) {
    for (unsigned humans = 1; humans <= 4; ++humans) {
        RnrRaceCar *c = setup(4);
        r.humans = (uint8_t)humans;
        c[0].hp = 3;
        /* The first hit leaves one HP. Only the second driver's shot
           earns a bonus, and only when that driver is human. */
        RnrRaceObject hit = {.x=56*256,.y=188*256,.kind=1,.life=5,.owner=1};
        r.objects[0] = hit;
        step(0);
        CHECK(e.hit == 1 && !e.hammered && !e.wreck && !e.knockout && !c[1].bonus);
        hit.owner = 2;
        hit.z = c[0].height >> 8;
        r.objects[0] = hit;
        step(0);
        CHECK(!e.hammered && !e.mine);
        CHECK(e.wreck == 1 && e.knockout == (humans >= 3 ? 4 : 0));
        CHECK(!c[0].bonus && !c[1].bonus && c[2].bonus == (humans >= 3 ? 1000 : 0));
    }
    RnrRaceCar *c = setup(2);
    r.humans = 1;
    c->hp = 1;
    r.objects[0] = (RnrRaceObject){.x=56*256,.y=188*256,.kind=1,.life=5,.owner=1};
    step(0);
    CHECK(e.hammered == 1 && e.wreck == 1 && !e.knockout && !c->bonus);
}

static void rollback(void) {
    RnrRaceCar *c = setup(2);
    r.humans = 1;
    c[0].road.u = 32;
    c[0].vehicle.x = 12*256;
    c[0].vehicle.y = 159*256;
    g.cars[1].equipment[0] = 3;
    for (unsigned n = 0; n < 200 && !e.fire; ++n) step(0);
    CHECK(e.fire == 2);
    RnrRace rewind, end;
    memcpy(&rewind,&r,sizeof(r));
    RnrRaceEvents events[120];
    for (unsigned pass = 0; pass < 2; ++pass) {
        memcpy(&r,&rewind,sizeof(r));
        for (unsigned n = 0; n < 120; ++n) {
            step(n%9 == 0 ? RACE_Y | RACE_X : 0);
            if (!pass) events[n] = e;
            else CHECK(!memcmp(&events[n],&e,sizeof(e)));
        }
        if (!pass) memcpy(&end,&r,sizeof(r));
        else CHECK(!memcmp(&end,&r,sizeof(r)));
    }
    CHECK(rewind.random != end.random && events[0].hit == 1);
}

int main(void) {
    pickups();
    held_oil();
    hazards();
    effects();
    flexible_equipment();
    recovery();
    credit();
    rollback();
    puts("events: pickups, hazards, equipment, reentry and rollback passed");
    return 0;
}
