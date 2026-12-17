/* Standalone vectors for the vehicle model. No machine, game data or renderer. */
#include "rnr_vehicle.h"
#include <stdio.h>
#include <stdlib.h>

#define CHECK(cond) do { if (!(cond)) { \
    fprintf(stderr, "vehicle line %d: %s\n", __LINE__, #cond); exit(EXIT_FAILURE); \
} } while (0)

static const RnrDriveInput coast = {0};
static const RnrDriveInput gas = {.throttle = 1};
static const RnrHandling pavement = {
    .base_speed = 38, .limit = 38, .acceleration = 128,
    .grip = 128, .damping = 3, .drag = -2
};

static RnrVehicle rolling(int8_t speed) {
    RnrVehicle car = {.speed = speed, .vx = speed, .grip_phase = 128, .power_phase = 128};
    return car;
}

static void limits(void) {
    CHECK(rnr_vehicle_limit(38, 0, 75) == 29);
    CHECK(rnr_vehicle_limit(38, 0, 110) == 42);
    CHECK(rnr_vehicle_limit(38, -2, 75) == 27);
    CHECK(rnr_vehicle_limit(38, 2, 0) == 40);
    CHECK(rnr_vehicle_limit(38, 2, 100) == 40);
    CHECK(rnr_vehicle_limit(48, 0, 110) == 48);
    /* The human adjustment only runs on a computed limit in [1,48]. */
    CHECK(rnr_vehicle_limit(48, 2, 75) == 50);
    CHECK(rnr_vehicle_limit(2, -2, 110) == 0);
}

static void steering(void) {
    RnrDriveInput right = {.right = 1}, left = {.left = 1};
    RnrVehicle car = rolling(0);
    rnr_vehicle_steer(&car, right, 0);
    CHECK(!car.heading && !car.turn_phase);
    car.speed = 10;
    rnr_vehicle_steer(&car, coast, 0);
    CHECK(car.turn_phase == 255);
    rnr_vehicle_steer(&car, right, 0);
    CHECK(car.heading == 2 && car.turn_phase == 127);
    rnr_vehicle_steer(&car, right, 0);
    CHECK(car.heading == 2 && car.turn_phase == 255);
    left.sharp = 1;
    rnr_vehicle_steer(&car, left, 0);
    CHECK(car.heading == 0 && car.turn_phase == 254);
    rnr_vehicle_steer(&car, left, 0);
    CHECK(car.heading == 31 && car.turn_phase == 253);
    rnr_vehicle_steer(&car, right, 1);
    car.slip = 1;
    rnr_vehicle_steer(&car, right, 0);
    CHECK(car.heading == 31 && car.turn_phase == 253);

    /* Opponents can use intermediate headings and turn left on a tie. */
    car.slip = 0;
    RnrDriveInput bot = {.automatic = 1, .target_heading = 1};
    rnr_vehicle_steer(&car, bot, 0);
    CHECK(car.heading == 0);
    rnr_vehicle_steer(&car, bot, 0);
    CHECK(car.heading == 1);
    bot.target_heading = 17;
    rnr_vehicle_steer(&car, bot, 0);
    CHECK(car.heading == 0 && car.turn_phase == 253);
}

static void longitudinal(void) {
    /* Grip and power use separate carry pulses. A missed grip pulse
       defers the entire longitudinal update, including the power clock. */
    RnrVehicle car = rolling(34);
    rnr_vehicle_drive(&car, gas, pavement);
    CHECK(car.vx == 37 && !car.grip_phase && !car.power_phase);
    rnr_vehicle_drive(&car, gas, pavement);
    CHECK(car.vx == 37 && car.grip_phase == 128 && !car.power_phase);
    rnr_vehicle_drive(&car, gas, pavement);
    CHECK(car.vx == 37 && !car.grip_phase && car.power_phase == 128);
    rnr_vehicle_drive(&car, gas, pavement);
    rnr_vehicle_drive(&car, gas, pavement);
    CHECK(car.speed == 38 && car.vx == 38);

    RnrDriveInput brake = {.brake = 1, .throttle = 1};
    car = rolling(-17);
    rnr_vehicle_drive(&car, brake, pavement);
    CHECK(car.speed == -11 && car.vx == -11);
    car = rolling(5);
    rnr_vehicle_drive(&car, brake, pavement);
    CHECK(car.vx == -1);
    car = rolling(4);
    rnr_vehicle_drive(&car, brake, pavement);
    CHECK(!car.vx);
    car = rolling(-4);
    rnr_vehicle_drive(&car, coast, pavement);
    CHECK(!car.vx && car.power_phase == 128);
    car = rolling(-5);
    rnr_vehicle_drive(&car, coast, pavement);
    CHECK(car.vx == -3);

    RnrHandling road = pavement;
    road.limit = 28;
    road.boost = 9;
    car = rolling(36);
    rnr_vehicle_drive(&car, brake, road);
    CHECK(car.vx == 43 && car.power_phase == 128);
    road.base_speed = 47;
    car = rolling(41);
    rnr_vehicle_drive(&car, coast, road);
    CHECK(car.vx == 48);

    /* Bots coast. Human drivers get forward thrust on either type of
       jump, without tire grip or lateral steering in the air. */
    road.airborne = 1;
    car = rolling(30);
    car.vy = 7;
    rnr_vehicle_drive(&car, gas, road);
    CHECK(car.vx == 30 && car.vy == 7);
    road.air_thrust = 1;
    road.boost = 0;
    rnr_vehicle_drive(&car, gas, road);
    CHECK(car.vx == 30 && car.vy == 7);
    road.boost = 20;
    rnr_vehicle_drive(&car, coast, road);
    CHECK(car.vx == 42 && car.vy == 7);
    rnr_vehicle_drive(&car, coast, road);
    CHECK(car.vx == 48 && car.vy == 7);
    road.base_speed = 38;
    road.boost = 1;
    rnr_vehicle_drive(&car, coast, road);
    CHECK(car.vx == 48 && car.vy == 7);
}

static void traction(void) {
    RnrVehicle car = rolling(20);
    car.vy = -8;
    car.grip_phase = 236;
    car.slip = 2;
    rnr_vehicle_drive(&car, coast, pavement);
    CHECK(car.slip == 1 && car.grip_phase == 246 && car.vx == 20 && car.vy == -8);
    rnr_vehicle_drive(&car, coast, pavement);
    CHECK(!car.slip && !car.grip_phase && car.vx == 19 && car.vy == -5);
    car = rolling(10);
    car.vy = 4;
    rnr_vehicle_drive(&car, gas, pavement);
    CHECK(car.vx == 13 && !car.vy);

    RnrHandling road = pavement;
    road.inhibit_grip = 1;
    car = rolling(-28);
    car.vy = 1;
    car.heading = 4;
    /* Carry from the two signed products affects this diagonal by one. */
    rnr_vehicle_drive(&car, gas, road);
    CHECK(car.speed == -20 && car.vx == -28 && car.vy == 1 && car.grip_phase == 128);
    car = rolling(10);
    car.vy = -10;
    car.heading = 4;
    rnr_vehicle_drive(&car, gas, pavement);
    CHECK(car.speed == 17 && car.vx == 12 && car.vy == -12);
    car = rolling(0);
    car.heading = 8;
    rnr_vehicle_drive(&car, gas, pavement);
    CHECK(car.speed == 3 && car.vx == 0 && car.vy == -3);

    road.airborne = 1;
    car = rolling(55);
    car.vy = -52;
    rnr_vehicle_drive(&car, gas, road);
    CHECK(car.speed == 48 && car.vy == -48 && car.vx == 48);
    CHECK(car.grip_phase == 128 && car.power_phase == 128);
}

static void slopes(void) {
    RnrVehicle car = rolling(20);
    RnrHandling hill = pavement;
    hill.incline = 1;
    hill.slope_x = 2;
    hill.slope_y = -1;
    for (int i = 0; i < 3; ++i) rnr_vehicle_drive(&car, coast, hill);
    CHECK(car.slope_phase == 192 && car.vx == 20 && !car.vy);
    rnr_vehicle_drive(&car, coast, hill);
    CHECK(!car.slope_phase && car.vx == 18 && car.vy == 1);
    hill.road_level = 8;
    hill.incline = -1;
    rnr_vehicle_drive(&car, coast, hill);
    CHECK(car.slope_phase == 128 && car.vx == 18);
    rnr_vehicle_drive(&car, coast, hill);
    CHECK(!car.slope_phase && car.vx == 22 && car.vy == -1);
    hill.disabled = 1;
    car.slip = 2;
    rnr_vehicle_drive(&car, gas, hill);
    CHECK(!car.slope_phase && car.slip == 2 && car.vx == 22 && car.vy == -1);
}

static void movement(void) {
    RnrVehicle car = {.x = -1, .y = 1, .vx = 1, .vy = -1};
    rnr_vehicle_integrate(&car);
    CHECK(car.x == 63 && car.y == -31);
    car.x = 8388607;
    car.y = -8388608;
    car.vx = 127;
    car.vy = -128;
    rnr_vehicle_integrate(&car);
    CHECK(car.x == -8384513 && car.y == 8384512);
    car.vx = -128;
    car.vy = 127;
    rnr_vehicle_integrate(&car);
    CHECK(car.x == 8388607 && car.y == 8388576);

    /* Recovery tests integer position, retaining the low byte. The
       near range for Y includes -8 but excludes +8. */
    car.x = -1;
    car.y = 200;
    CHECK(!rnr_vehicle_recover(&car, 14, 8));
    CHECK(car.vx == 60 && car.vy == 64);
    rnr_vehicle_integrate(&car);
    CHECK(car.x == 14*256+255 && car.y == 8*256+200);
    CHECK(rnr_vehicle_recover(&car, 14, 8));
    CHECK(!car.vx && !car.vy);
    CHECK(!rnr_vehicle_recover(&car, -3, 0));
    CHECK(car.vx == -64 && car.vy == -32);
    car.x = 32767*256;
    car.y = -32768*256;
    CHECK(!rnr_vehicle_recover(&car, -32768, 32767));
    CHECK(car.vx == 4 && car.vy == -4);
}

static void landings(void) {
    CHECK(rnr_vehicle_landing(0,17,0,246,10,0) == RNR_AIR);
    CHECK(rnr_vehicle_landing(0,16,0,246,10,0) == RNR_HARD);
    CHECK(rnr_vehicle_landing(1,2,0,247,10,0) == RNR_SOFT);
    CHECK(rnr_vehicle_landing(1,2,0,246,10,23) == RNR_PAD);
    CHECK(rnr_vehicle_landing(1,2,0,32,10,0) == RNR_RISING);
    CHECK(rnr_vehicle_landing(1,2,0,33,10,0) == RNR_HARD);
    CHECK(rnr_vehicle_dampen(3) == 1 && rnr_vehicle_dampen(-3) == -3);
    CHECK(rnr_vehicle_dampen(-128) == -96 && rnr_vehicle_dampen(127) == 94);
}

int main(void) {
    landings();
    limits();
    steering();
    longitudinal();
    traction();
    slopes();
    movement();
    return 0;
}
