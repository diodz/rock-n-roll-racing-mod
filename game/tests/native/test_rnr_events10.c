#include "rnr_events10.h"
#include "rnr_equipment.h"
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
    CHECK(rnr_damage_table(g.damage,NULL,0));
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

static void minigun(void) {
    const uint16_t button[3] = {RACE_Y,RACE_A,RACE_X};
    CHECK(rnr_equip_label(RNR_MINIGUN) == 8);
    CHECK(rnr_equip_label(RNR_DYNAMITE) == 9);
    CHECK(rnr_equip_label(RNR_EQUIPMENT_COUNT) == 255);
    for (unsigned s=0; s<3; ++s) {
        for (unsigned gear=0; gear<RNR_EQUIPMENT_COUNT; ++gear)
            CHECK(rnr_equip_decode(s,rnr_equip_encode(s,gear)) == gear);
        CHECK(rnr_equip_encode(s,8) == 8 && rnr_equip_decode(s,RNR_EQUIPMENT_COUNT) == 255);
        RnrRaceCar *c = setup(1);
        g.cars[0].equipment[s] = RNR_MINIGUN;
        CHECK(rnr_equip_valid(g.cars[0].equipment));
        c->charges[s] = 42;
        for (unsigned second=0; second<8; ++second) {
            unsigned count = 0;
            for (unsigned tick=0; tick<20; ++tick) {
                step(button[s]);
                CHECK(e.minigun == e.forward && e.forward == e.fire);
                count += e.minigun;
            }
            CHECK(count == (second < 7 ? 6 : 0));
            CHECK(c->charges[s] == (second < 7 ? 42-6*(second+1) : 0));
        }
    }

    /* A tap, followed by a release, never spends a complete charge. */
    RnrRaceCar *c = setup(1);
    memcpy(g.cars[0].equipment,(uint8_t[]){8,6,7},3);
    c->charges[0] = 6;
    step(RACE_Y | RACE_A | RACE_X);
    CHECK(e.minigun == 1 && e.jump && e.boost && c->charges[0] == 5);
    CHECK(r.objects[0].kind == RNR_TRACER && r.objects[0].tile == RNR_TRACER_TILE);
    CHECK(r.objects[0].life == RNR_TRACER_LIFE && r.objects[0].owner == 0);
    wait_ticks(RNR_TRACER_LIFE);
    for (unsigned k=0; k<RNR_OBJECT_SLOTS; ++k)
        CHECK(r.objects[k].kind != RNR_TRACER && r.objects[k].kind != RNR_SPARK);
    CHECK(c->charges[0] == 5 && c->air && c->boost);
    step(RACE_Y);
    CHECK(e.minigun && c->charges[0] == 4);

    /* A successful shot needs object space and obeys the shared cooldown. */
    c = setup(1);
    g.cars[0].equipment[1] = RNR_MINIGUN;
    for (unsigned k=0; k<RNR_OBJECT_SLOTS; ++k)
        r.objects[k] = (RnrRaceObject){.kind=11,.life=2};
    step(RACE_A);
    CHECK(!e.fire && c->charges[1] == 3 && !c->item_delay && !c->gun_phase);
    step(RACE_A);
    CHECK(e.minigun && c->charges[1] == 2 && c->item_delay == 3);
    step(RACE_Y);
    CHECK(!e.fire && c->charges[0] == 3);
    wait_ticks(1);
    step(RACE_Y);
    CHECK(e.fire && !e.minigun && c->charges[0] == 2);

    /* Top up a partial magazine without losing the remaining rounds.
       Reserve restores the purchased supply, pickups can go to seven. */
    c = setup(1);
    g.cars[0].equipment[2] = RNR_MINIGUN;
    g.cars[0].ability = 2;
    g.item_count = 1;
    g.items[0] = (RnrRaceItem){.col=72,.row=66,.tile=RNR_TILE_MONEY};
    c->charges[2] = 8;
    step(0);
    CHECK(e.pickup && c->charges[2] == 14);
    r.taken[0] = 0;
    step(0);
    CHECK(e.pickup && c->charges[2] == 18);
    g.items[0].tile = RNR_TILE_CHARGE;
    c->charges[2] = 29;
    r.taken[0] = 0;
    step(0);
    CHECK(e.pickup && c->charges[2] == 35);
    c->charges[2] = 41;
    r.taken[0] = 0;
    step(0);
    CHECK(e.pickup && c->charges[2] == 42);

    /* The gun report and rear effect can both occur for the same car. */
    c = setup(1);
    g.cars[0].equipment[0] = RNR_MINIGUN;
    step(RACE_Y|RACE_A);
    CHECK(e.minigun == 1 && e.forward == 1 && e.rear == 1 && !e.oil);

    /* Four held guns can empty their belts without starving a later
       player of projectile slots or overwriting still-live tracers. */
    c = setup(4);
    const uint16_t held[4] = {RACE_Y,RACE_Y,RACE_Y,RACE_Y};
    for (unsigned i=0; i<4; ++i) {
        c[i].vehicle.y += i*128*256;
        c[i].charges[0] = RNR_MINIGUN_MAX;
        g.cars[i].equipment[0] = RNR_MINIGUN;
    }
    for (unsigned t=0; t<140; ++t) {
        memset(&e,0,sizeof e);
        rnr_events_tick(&r,&g,held,&e);
        unsigned shot = t%10 == 0 || t%10 == 3 || t%10 == 6;
        CHECK(e.minigun == (shot ? 15 : 0) && !e.hit);
        for (unsigned i=0; i<4; ++i) c[i].last_pad = held[i];
    }
    for (unsigned i=0; i<4; ++i) CHECK(!c[i].charges[0]);
}

static void tracers(void) {
    RnrRaceCar *c = setup(2);
    g.cars[0].equipment[0] = RNR_MINIGUN;
    c->charges[0] = 6;
    c[1].hp = 3;
    c[1].vehicle.x = 20*256;
    c[1].vehicle.y = 164*256;
    step(RACE_Y);
    step(RACE_Y);
    CHECK(e.hit == 2 && c[1].half_hit && c[1].hp == 3);
    CHECK(r.objects[0].kind == RNR_SPARK && r.objects[0].tile == RNR_SPARK_TILE);
    CHECK(!c[1].air && !c[1].vz && c[1].vehicle.heading == 12);
    RnrRace checkpoint = r, expected;
    for (unsigned pass=0; pass<2; ++pass) {
        r = checkpoint;
        unsigned hits = 1;
        for (unsigned n=0; n<18; ++n) {
            step(RACE_Y);
            if (!e.hit) continue;
            ++hits;
            CHECK(c[1].hp == 3-hits/2 && c[1].half_hit == (hits & 1));
            CHECK(!c[1].air && !c[1].vz && c[1].vehicle.heading == 12);
            CHECK(e.knockout == (hits == 6) && e.wreck == (hits == 6 ? 2 : 0));
        }
        CHECK(hits == 6 && !c->charges[0] && c->bonus == 1000);
        if (pass) CHECK(!memcmp(&expected,&r,sizeof r));
        else expected = r;
    }

    /* A shot can cross a ground vehicle and hit a rival at jump height. */
    c = setup(3);
    g.cars[0].equipment[0] = RNR_MINIGUN;
    c->air = c[2].air = 1;
    c->height = c[2].height = 32*256;
    c[1].vehicle.x = c[2].vehicle.x = 20*256;
    c[1].vehicle.y = c[2].vehicle.y = 164*256;
    step(RACE_Y);
    step(0);
    CHECK(e.hit == 4 && !c[1].half_hit && c[2].half_hit);
    g.item_count = 1;
    g.items[0] = (RnrRaceItem){.col=65,.row=65,.tile=RNR_TILE_REPAIR};
    c[1].height = 30*256;
    c[2].height = 0;
    step(0);
    CHECK(e.pickup == 4 && !c[2].half_hit);
}

static void dynamite(void) {
    const uint16_t button[3] = {RACE_Y,RACE_A,RACE_X};
    for (unsigned s=0; s<3; ++s) {
        RnrRaceCar *c = setup(1);
        g.cars[0].equipment[s] = RNR_DYNAMITE;
        c->vehicle.heading = 0;
        step(button[s]);
        CHECK(e.fire == 1 && e.rear == 1 && !e.forward && !e.oil && !e.detonate);
        CHECK(c->charges[s] == 2 && c->rear_delay == 4 && !c->shield);
        CHECK(!r.drops[0].tile && r.objects[0].kind == RNR_DYNAMITE_STICK);
        CHECK(r.objects[0].life == 40 && r.objects[0].tile == RNR_DYNAMITE_TILE);
        CHECK(r.objects[0].x == (48+8-16)*256 && r.objects[0].y == (176+12)*256);
        for (unsigned t=0; t<5; ++t) step(button[s]);
        CHECK(!e.fire && c->charges[s] == 2 && !r.objects[1].kind);
        step(0);
        c->vehicle.heading = 16;
        step(button[s]);
        CHECK(e.rear && c->charges[s] == 1 && r.objects[1].x == (48+8+16)*256);
    }

    /* No stock or cooldown is lost on an airborne tap, a gap or a full pool. */
    RnrRaceCar *c = setup(1);
    g.cars[0].equipment[1] = RNR_DYNAMITE;
    c->air = 1;
    step(RACE_A);
    CHECK(!e.fire && !c->rear_delay && c->charges[1] == 3);
    c->air = 0;
    step(0);
    g.grid[58*16] = RNR_FALL_TILE;
    step(RACE_A);
    CHECK(!e.fire && !c->rear_delay && c->charges[1] == 3);
    g.grid[58*16] = 4;
    step(0);
    for (unsigned k=0; k<RNR_OBJECT_SLOTS; ++k)
        r.objects[k] = (RnrRaceObject){.kind=11,.life=2};
    step(RACE_A);
    CHECK(!e.fire && !c->rear_delay && c->charges[1] == 3);
    step(0);
    r.pressed[0] = RACE_A;
    step(0);
    CHECK(e.rear == 1 && c->charges[1] == 2);
}

static void blast(void) {
    RnrRaceCar *c = setup(4);
    g.cars[0].equipment[1] = RNR_DYNAMITE;
    step(RACE_A);
    RnrRaceObject *o = r.objects;
    int32_t x = o->x, y = o->y;
    c[1].vehicle.x = x - 8*256;
    c[1].vehicle.y = y - 12*256;
    c[3].vehicle.x += 100*256;
    for (unsigned t=1; t<RNR_FUSE_TICKS; ++t) {
        step(0);
        CHECK(!e.hit && !e.detonate && o->phase == t && o->life == RNR_FUSE_TICKS-t);
        CHECK(o->kind == RNR_DYNAMITE_STICK && o->x == x && o->y == y && !o->z);
        CHECK(e.fuse == (t == 20 || t == 30 || t == 35 || t == 38));
    }
    /* The third car is one subpixel outside the 24-32-40 triangle.
       The fourth arrives directly on the stick on the final tick. */
    c[3].vehicle = c[1].vehicle;
    c[1].vehicle.x += 24*256;
    c[1].vehicle.y += 32*256;
    c[2].vehicle = c[1].vehicle;
    ++c[2].vehicle.x;
    step(0);
    CHECK(e.detonate == 1 && !e.fuse && e.hit == 11 && e.spin == 11 && !e.wreck);
    CHECK(o->kind == RNR_DYNAMITE_BLAST && o->tile == RNR_BLAST_TILE);
    CHECK(o->life == RNR_BLAST_TICKS && !o->phase && o->x == x && o->y == y);
    CHECK(c->hp == 2 && c[1].hp == 2 && c[2].hp == 6 && c[3].hp == 2);
    CHECK(c->air && c->vz && c->vehicle.slip && c->vehicle.heading != 12);
    CHECK(c->vehicle.vx < 0 && c->vehicle.vy < 0 && c[1].vehicle.vx > 0 && c[1].vehicle.vy > 0);
    CHECK(!c[2].air && !c[2].vehicle.slip && c[3].vehicle.vx);
    c[2].vehicle = c[3].vehicle;
    for (unsigned t=1; t<=RNR_BLAST_TICKS; ++t) {
        step(0);
        CHECK(!e.hit && !e.detonate && c[2].hp == 6);
        CHECK(o->life == RNR_BLAST_TICKS-t && (o->kind != 0) == (o->life != 0));
    }

    /* A miss still explodes. Respect another road level, flight, respawn
       protection and a finished car, regardless of who planted the stick. */
    c = setup(4);
    g.cars[2].equipment[1] = RNR_DYNAMITE;
    r.pressed[2] = RACE_A;
    step(0);
    wait_ticks(RNR_FUSE_TICKS-1);
    c->height = 16*256;
    c[1].air = 1;
    c[2].invincible = 2;
    c[3].laps = 0;
    step(0);
    CHECK(e.detonate == 4 && !e.hit && !e.wreck && !e.spin);

    /* Only a nearby active human hears the fuse, even with a CPU on top. */
    c = setup(3);
    r.humans = 2;
    memset(c[2].charges,0,sizeof c[2].charges);
    g.cars[1].equipment[1] = RNR_DYNAMITE;
    r.pressed[1] = RACE_A;
    step(0);
    c[1].vehicle.y += 100*256;
    c->vehicle.x = o->x + (2*RNR_BLAST_RADIUS-8)*256 + 1;
    c->vehicle.y = o->y - 12*256;
    wait_ticks(20);
    CHECK(!e.fuse);
    --c->vehicle.x;
    wait_ticks(10);
    CHECK(e.fuse == 2);
    c->laps = 0;
    wait_ticks(5);
    CHECK(!e.fuse);

    /* A driver's own wreck earns nothing. Each rival wreck earns credit. */
    c = setup(3);
    g.cars[0].equipment[1] = RNR_DYNAMITE;
    c->hp = c[1].hp = c[2].hp = 4;
    step(RACE_A);
    wait_ticks(20);
    RnrRace saved = r, after;
    for (unsigned pass=0; pass<2; ++pass) {
        r = saved;
        wait_ticks(20);
        CHECK(e.detonate == 1 && e.wreck == 7 && e.knockout == 1 && !e.spin);
        CHECK(c->bonus == 2000 && !c[1].bonus && !c[2].bonus);
        if (!pass) after = r;
        else CHECK(!memcmp(&after,&r,sizeof r));
    }
}

static void weapon_tuning(void) {
    const uint8_t defaults[] = {4,4,0,6,2,2,0,0,1,8};
    uint8_t values[] = {5,3,7,9,1,11,0,0,2,0};
    RnrRaceCar *c = setup(2);
    CHECK(!memcmp(g.damage,defaults,sizeof defaults));
    CHECK(g.damage[RNR_INFERNO]==1 && !g.damage[RNR_GRAPPLE]);
    uint8_t full[RNR_DAMAGE_COUNT]={0};
    full[RNR_GRAPPLE]=1;
    CHECK(!rnr_damage_table(g.damage,full,sizeof full));
    full[RNR_GRAPPLE]=0;
    full[RNR_INFERNO]=5;
    CHECK(rnr_damage_table(g.damage,full,sizeof full) && g.damage[RNR_INFERNO]==5);
    CHECK(rnr_damage_table(g.damage,defaults,sizeof defaults) && g.damage[RNR_INFERNO]==1);
    CHECK(!rnr_damage_table(g.damage,values,sizeof values-1));
    CHECK(!rnr_damage_table(g.damage,NULL,sizeof values));
    for (unsigned i=0; i<sizeof values; ++i) {
        uint8_t copy[sizeof values];
        memcpy(copy,values,sizeof copy);
        copy[i] = i == 6 || i == 7 ? 1 : 25;
        CHECK(!rnr_damage_table(g.damage,copy,sizeof copy));
        CHECK(!memcmp(g.damage,defaults,sizeof defaults));
    }

    /* A normal hit retains its lift even when the chosen amount is 0 or
       half a point. A tracer never behaves like a heavy projectile. */
    static const uint8_t rounds[] = {1,3,4,5,RNR_MINIGUN};
    for (unsigned j=0; j<sizeof rounds; ++j) {
        unsigned id = rounds[j];
        for (unsigned damage=0; damage<=24; ++damage) {
            c = setup(2);
            c->hp = 12;
            values[id] = (uint8_t)damage;
            CHECK(rnr_damage_table(g.damage,values,sizeof values));
            r.objects[0] = (RnrRaceObject){.x=56*256,.y=188*256,.life=5,.owner=1,
                .kind=id == RNR_MINIGUN ? RNR_TRACER : (uint8_t)id};
            step(0);
            CHECK(e.hit == 1 && c->hp == 12-damage/2 && c->half_hit == (damage&1));
            CHECK(e.wreck == (damage == 24));
            CHECK(c->air == (id != RNR_MINIGUN && damage < 24));
        }
    }

    /* Two fractional impacts from different weapons add exactly. */
    c = setup(2);
    g.damage[1] = 3;
    g.damage[3] = 5;
    r.objects[0] = (RnrRaceObject){.x=56*256,.y=188*256,.kind=1,.life=5,.owner=1};
    step(0);
    CHECK(c->hp == 5 && c->half_hit);
    r.objects[0] = (RnrRaceObject){.x=56*256,.y=188*256,.kind=3,.life=5,.owner=1};
    step(0);
    CHECK(c->hp == 2 && !c->half_hit);

    /* Mines placed by drivers are configurable. The track's own hazards
       still deal their usual two points. */
    c = setup(2);
    g.damage[0] = 5;
    step(RACE_A);
    step(0);
    CHECK(e.hit == 2 && c[1].hp == 4 && c[1].half_hit && c[1].air);
    c = setup(1);
    g.damage[0] = 24;
    g.item_count = 1;
    g.items[0] = (RnrRaceItem){.col=72,.row=66,.tile=RNR_TILE_HAZARD};
    step(0);
    CHECK(e.hit == 1 && c->hp == 4 && !c->half_hit && c->air);

    /* A slick stays on the track but damages each vulnerable car only
       once. Its mask is part of a rewind and the usual immunities hold. */
    c = setup(4);
    g.damage[2] = 3;
    g.cars[0].equipment[1] = 2;
    for (unsigned i=0; i<4; ++i) c[i].vehicle.speed = 10;
    g.cars[2].model = 1;
    c[3].vehicle.speed = 9;
    step(RACE_A);
    step(0);
    CHECK(e.hit == 2 && r.drops[0].oil_hits == 2 && c[1].hp == 5 && c[1].half_hit);
    CHECK(c[1].vehicle.slip && !c[2].vehicle.slip && !c[3].vehicle.slip);
    RnrRace before = r;
    for (unsigned pass=0; pass<2; ++pass) {
        r = before;
        c[3].vehicle.speed = 10;
        step(0);
        CHECK(e.hit == 8 && r.drops[0].oil_hits == 10 && c[3].hp == 5);
        wait_ticks(24);
        CHECK(!e.hit && r.drops[0].oil_hits == 11 && c[0].hp == 5);
        CHECK(c[1].hp == 5 && c[2].hp == 6 && c[3].hp == 5);
    }
    c = setup(1);
    g.damage[2] = 24;
    c->vehicle.speed = 10;
    g.item_count = 1;
    g.items[0] = (RnrRaceItem){.col=72,.row=66,.tile=RNR_TILE_OIL};
    step(0);
    CHECK(!e.hit && c->hp == 6 && c->vehicle.slip);

    /* Zero, historical 3 HP and fractional values use the same fuse and
       throw the surviving owner outward. */
    for (unsigned damage=0; damage<=9; damage+=3) {
        c = setup(1);
        g.damage[RNR_DYNAMITE] = (uint8_t)damage;
        g.cars[0].equipment[1] = RNR_DYNAMITE;
        step(RACE_A);
        wait_ticks(RNR_FUSE_TICKS);
        CHECK(e.detonate && e.spin && c->air && c->vehicle.slip);
        CHECK(c->hp == 6-damage/2 && c->half_hit == (damage&1));
    }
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

static void wheel_skills(void) {
    for (unsigned tier=0; tier<=3; ++tier) {
        RnrRaceCar *c = setup(1);
        g.cars[0].equipment[2] = 7;
        g.wheel_skills = 1;
        g.suspension[0] = (uint8_t)tier;
        step(RACE_X);
        CHECK(c->air && c->vehicle.jet_flight == 1 && c->charges[2] == 2);
        CHECK(c->height == (c->road.height+13+3*tier)*256+127);
    }
    /* The car overlaps only the second patch of the straight. */
    for (unsigned patch=1; patch<=2; ++patch) {
        RnrRaceCar *c = setup(1);
        g.wheel_skills = 1;
        g.grid[58*16+14] = (uint8_t)patch;
        g.grid[58*16+15] = 2;
        e.land = 1;
        rnr_events_tick(&r,&g,(uint16_t[4]){0},&e);
        CHECK(!!c->vehicle.burst == (patch == 1));
    }
    for (unsigned crash=0; crash<2; ++crash) {
        RnrRaceCar *c = setup(1);
        g.wheel_skills = 1;
        e.land = 1;
        e.crash = (uint8_t)crash;
        rnr_events_tick(&r,&g,(uint16_t[4]){0},&e);
        CHECK(e.boost == !crash && c->vehicle.burst == (crash ? 0 : 5));
    }
}

static RnrRaceCar *sprayer(void) {
    RnrRaceCar *c=setup(2);
    g.cars[0].equipment[0]=RNR_INFERNO;
    c->charges[0]=RNR_FUEL;
    c->vehicle.heading=0;
    c[1].vehicle.x+=24*256;
    return c;
}

static void inferno(void) {
    RnrRaceCar *c=sprayer();
    step(RACE_Y);
    CHECK(e.flame==1 && e.ignite==2 && c[1].half_hit && !c[1].air && !e.forward);
    for (unsigned i=1;i<20;i++) step(RACE_Y);
    CHECK(!c->charges[0] && c[1].hp==4 && c[1].half_hit && c[1].burn==40);
    wait_ticks(40);
    CHECK(!c->flaming && !c[1].burn && c[1].hp==3 && c[1].half_hit);
    c=sprayer();
    c->vehicle.heading=16;
    step(RACE_Y);
    CHECK(!e.hit);
    c->vehicle.heading=0;
    c[1].air=1;
    step(RACE_Y);
    CHECK(!e.hit);
    c[1].air=0;
    step(0);
    CHECK(!e.flame && c->charges[0]==18);
    g.damage[RNR_INFERNO]=0;
    step(RACE_Y);
    CHECK(!e.hit && !c[1].burn);
    c=sprayer();
    c[1].hp=1;
    step(RACE_Y);
    wait_ticks(20);
    CHECK(e.knockout==1 && c->bonus==1000 && !c[1].burn);
    c=sprayer();
    g.cars[0].equipment[2]=7;
    step(RACE_Y|RACE_X);
    CHECK(!e.flame && c->air && c->charges[0]==20);
    c=sprayer();
    r.humans=1;
    g.cars[1].equipment[0]=RNR_INFERNO;
    c[1].vehicle.heading=16;
    step(0);
    CHECK(e.flame==2 && e.ignite==1);
    c=sprayer();
    g.item_count=1;
    g.items[0]=(RnrRaceItem){.col=78,.row=66,.tile=RNR_TILE_OIL};
    r.drops[0]=(RnrRaceDrop){.col=81,.row=66,.tile=RNR_TILE_OIL,.oil_hits=1};
    c[1].vehicle.x=c->vehicle.x;
    step(RACE_Y);
    CHECK(r.taken[0]==2 && r.drops[0].oil_hits==17);
    wait_ticks(3600);
    c[1].vehicle.x+=24*256;
    c[1].hp=1;
    step(0);
    CHECK(e.ignite==2 && c[1].half_hit);
    wait_ticks(4);
    CHECK(e.knockout==1 && c->bonus==1000 && r.taken[0]==2);
    c->vehicle.x+=36*256;
    step(0);
    CHECK(e.ignite==1 && r.drops[0].oil_hits==17);
    RnrRaceObject *stick=&r.objects[0];
    *stick=(RnrRaceObject){.kind=RNR_DYNAMITE_STICK,.life=40,.owner=1,
        .x=c->vehicle.x+8*256,.y=c->vehicle.y+12*256,.z=c->road.height};
    step(0);
    CHECK(e.detonate==2 && stick->kind==RNR_DYNAMITE_BLAST);
    c=sprayer();
    *stick=(RnrRaceObject){.kind=RNR_DYNAMITE_STICK,.life=40,.owner=1,
        .x=c->vehicle.x+32*256,.y=c->vehicle.y+12*256,.z=c->road.height};
    step(RACE_Y);
    CHECK(e.detonate==2 && stick->kind==RNR_DYNAMITE_BLAST);
}

int main(void) {
    inferno();
    wheel_skills();
    pickups();
    held_oil();
    hazards();
    effects();
    flexible_equipment();
    minigun();
    tracers();
    dynamite();
    blast();
    weapon_tuning();
    recovery();
    credit();
    rollback();
    puts("events: pickups, hazards, equipment, reentry and rollback passed");
    return 0;
}
