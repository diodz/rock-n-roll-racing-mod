/* Manual and computer drivers on the same synthetic strip, no game data. */
#include "rnr_motion10.h"
#include "rnr_pair.h"
#include "rnr_respawn.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define CHECK(cond) do { if (!(cond)) { \
    fprintf(stderr,"motion10 line %d: %s\n",__LINE__,#cond); exit(EXIT_FAILURE); \
} } while (0)

static RnrGrid grid;
static RnrRace race;

static RnrRaceCar *setup(void) {
    memset(&grid,0,sizeof grid);
    memset(&race,0,sizeof race);
    grid.gravity = 4;
    grid.selectors[0] = 16;
    for (unsigned k = 0; k < 8; ++k) {
        grid.grid[16*k] = 4;
        grid.exits[k] = (uint8_t)(k+1);
    }
    grid.cars[0].handling = (RnrHandling){
        .base_speed=32,.grip=224,.acceleration=156,.drag=-3,.damping=3,.road_level=4
    };
    grid.cars[0].shocks = 32;
    race.humans = 1;
    RnrRaceCar *c = race.cars;
    c->hp = 8;
    c->laps = 1;
    c->vehicle = (RnrVehicle){.x=521*256,.y=-260*256,.heading=28};
    rnr_motion_init(&race,&grid);
    CHECK(c->road.cell == 0 && c->road.tile == 4 && c->next == 1);
    return c;
}

static RnrRaceEvents step(uint16_t pad) {
    uint16_t buttons[4] = {pad};
    RnrRaceEvents events = {0};
    rnr_motion_tick(&race,&grid,buttons,&events);
    return events;
}

static unsigned skid(unsigned model, int side, unsigned air, unsigned grip, unsigned human) {
    RnrRaceCar *c = setup();
    grid.cars[0].model = (uint8_t)model;
    race.humans = (uint8_t)human;
    c->vehicle.heading = 0;
    c->vehicle.vy = (int8_t)side;
    c->vehicle.grip_phase = (uint8_t)grip;
    c->air = (uint8_t)air;
    return step(0).skid;
}

static void tires(void) {
    for (unsigned model = 0; model < 5; ++model) {
        CHECK(!skid(model,24,0,255,1));
        CHECK(skid(model,25,0,255,1) == (model >= 2));
        CHECK(skid(model,-25,0,255,1) == (model >= 2));
        CHECK(!skid(model,30,1,255,1));
        CHECK(!skid(model,30,0,0,1));
        CHECK(!skid(model,30,0,255,0));
    }
}

static void controls(void) {
    RnrRaceCar *c = setup();
    RnrVehicle *v = &c->vehicle;
    for (int i = 0; i < 20; ++i) step(RACE_GAS);
    CHECK(v->speed > 20 && v->x > 521*256 && v->y > -260*256);
    RnrRace checkpoint = race;
    for (int i = 0; i < 3; ++i) step(RACE_GAS | RACE_LEFT | RACE_L);
    CHECK(v->heading == 0);
    race = checkpoint;
    for (int i = 0; i < 3; ++i) step(RACE_GAS | RACE_RIGHT | RACE_R);
    CHECK(v->heading == 24);
    race = checkpoint;
    for (int i = 0; i < 16; ++i) step(RACE_DOWN);
    CHECK(!v->speed && !v->vx && !v->vy);
    race = checkpoint;
    c->boost = 10;
    for (int i = 0; i < 5; ++i) step(RACE_GAS);
    CHECK(v->speed > grid.cars[0].handling.base_speed);
}

static void contact(void) {
    RnrRaceCar *a = setup(), *b = a+1;
    *b = *a;
    a->vehicle.speed = 32;
    a->vehicle.vx = a->vehicle.vy = 23;
    race.humans = 2;
    RnrRaceEvents ev = step(RACE_GAS);
    CHECK(ev.crash == 3 && ev.hit == 2 && a->hp == 8 && b->hp < 8);
    CHECK(a->cooldown == RNR_PAIR_HOLD && b->vehicle.slip == RNR_PAIR_SLIP);
    CHECK(!step(0).crash && a->cooldown == RNR_PAIR_HOLD-1);
    CHECK(b->vehicle.slip == RNR_PAIR_SLIP-1);

    a = setup();
    a->vehicle.x += 40*256;
    a->vehicle.y -= 20*256;
    grid.reflect[6][28] = 20;
    grid.rebound_x[0] = -90;
    grid.rebound_y[0] = 90;
    CHECK(step(0).crash == 1);
    CHECK(a->vehicle.heading == 20 && a->vehicle.vx < 0 && a->vehicle.vy > 0);
}

static void jumps(void) {
    RnrRaceCar *c = setup();
    grid.grid[16] = RNR_FALL_TILE;
    for (int k = 0; k < 32 && !c->fall; ++k) step(RACE_GAS);
    CHECK(c->fall == RNR_FALL_TICKS && c->safe_cell == 0);
    int32_t x = c->vehicle.x;
    step(RACE_GAS);
    CHECK(c->vehicle.x == x && c->fall == RNR_FALL_TICKS);

    /* Two successive ramps with no flat approach to the second. A tow
       must still be able to reach the original run-up if either fails. */
    for (unsigned mode = 0; mode <= 11; ++mode) {
        c = setup();
        if (mode < 10) {
            race.humans = 0;
            grid.cars[0].profile = (uint8_t)mode;
        } else if (mode == 11) {
            grid.cars[0].handling.base_speed = 36;
            grid.speed_percent = 75;
        }
        grid.slope_x[0][14] = grid.slope_y[0][14] = 2;
        for (unsigned k = 1; k <= 3; k += 2) {
            grid.grid[16*k+8] = 2;
            grid.grid[16*k+9] = 4;
            grid.grid[16*(k+1)] = RNR_FALL_TILE;
            grid.exits[k+1] = 255;
        }
        unsigned gaps = 0;
        for (int n = 0; n < 150 && (c->road.cell < 5 || c->air); ++n) {
            step(race.humans ? RACE_GAS : 0);
            CHECK(!c->fall);
            if (c->road.tile == RNR_FALL_TILE) {
                CHECK(c->air && c->safe_cell == 0);
                gaps |= 1u << c->road.cell;
            }
        }
        CHECK(gaps == ((1u << 2) | (1u << 4)));
        CHECK(!c->air && c->road.cell == 5 && c->safe_cell == 5);
    }
}

static RnrRaceCar *rolling(unsigned model, unsigned enabled) {
    RnrRaceCar *c = setup();
    grid.cars[0].model = (uint8_t)model;
    grid.wheel_skills = (uint8_t)enabled;
    c->vehicle.vx = c->vehicle.vy = 23;
    c->vehicle.speed = 32;
    return c;
}

static void wheels(void) {
    unsigned turn = RACE_GAS | RACE_LEFT | RACE_DOWN;
    for (unsigned model=0; model<=5; ++model) {
        RnrRaceCar *c = rolling(model,1);
        for (unsigned t=0; t<3; ++t) step(turn);
        CHECK(!!step(RACE_GAS).boost == (model >= 2));
        CHECK(c->vehicle.burst == (model >= 2 ? 4 : 0));
        CHECK(!c->boost && !c->vehicle.slide);
    }
    RnrRaceCar *c = rolling(2,0);
    for (unsigned t=0; t<6; ++t) step(turn);
    CHECK(!step(RACE_GAS).boost);
    c = rolling(3,1);
    CHECK(step(turn).skid);
    for (unsigned t=1; t<6; ++t) step(turn);
    CHECK(step(RACE_GAS).boost && c->vehicle.burst == 8);
    for (unsigned t=0; t<8; ++t) step(RACE_GAS);
    CHECK(!c->vehicle.burst);
    c = rolling(2,1);
    step(turn); step(turn);
    CHECK(!step(RACE_GAS).boost);
    step(turn); step(turn); step(turn);
    CHECK(!step(0).boost && !c->vehicle.slide);
    c = rolling(3,1);
    step(turn); step(turn); step(turn);
    step(RACE_GAS | RACE_R | RACE_DOWN);
    CHECK(c->vehicle.slide == -1 && !step(RACE_GAS).boost);
    c = rolling(3,1);
    c->vehicle.speed = 14;
    step(turn);
    CHECK(!c->vehicle.slide);
    c = rolling(3,1);
    for (unsigned t=0; t<3; ++t) step(RACE_GAS | RACE_L | RACE_DOWN);
    CHECK(step(RACE_GAS).boost);
    c = rolling(3,1);
    rnr_motion_jet(c);
    c->vehicle.jet_flight = 1;
    c->jet = 0; /* Shortcut allowance may expire before physical touchdown. */
    for (unsigned t=0; t<4; ++t) step(RACE_LEFT);
    CHECK(c->vehicle.heading == 30 && c->vehicle.vx > c->vehicle.vy);
    for (unsigned t=0; t<4; ++t) step(RACE_RIGHT);
    CHECK(c->vehicle.heading == 28);
    c->height = (c->road.height+1)*256;
    c->vz = (uint8_t)-40;
    CHECK(step(RACE_GAS).land && !c->air && !c->vehicle.jet_flight);
    CHECK(c->vehicle.vx >= 18 && c->vehicle.vy >= 18);
    CHECK(!step(RACE_GAS).land);
}

int main(void) {
    wheels();
    tires();
    controls();
    contact();
    jumps();
    return 0;
}
