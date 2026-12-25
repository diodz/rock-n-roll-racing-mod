#ifndef RNR_VEHICLE_H
#define RNR_VEHICLE_H

#include <stdint.h>

/* One car. World coordinates are signed 16.8 fixed point. Speed along
   the car's nose can differ from either component of world velocity. */
typedef struct {
    int32_t x, y;
    int8_t vx, vy, speed;
    uint8_t heading, turn_phase, power_phase, grip_phase, slope_phase, slip;
    /* Former padding, included in the existing rollback image. */
    int8_t slide;             /* signed count of consecutive turns */
    uint8_t jet_flight, burst;
} RnrVehicle;
_Static_assert(sizeof(RnrVehicle)==20,"Keep race checkpoint offsets stable");

typedef struct {
    /* Automatic steering follows a computer driver's target. Auto gas is already in throttle. */
    uint8_t automatic, target_heading;
    uint8_t left, right, sharp, throttle, brake;
} RnrDriveInput;

/* The track and rules supply tuning, not machine addresses or time.
   Slope impulses are for the new heading, after steering. */
typedef struct {
    uint8_t base_speed, limit, acceleration, grip, damping, boost;
    uint8_t airborne, air_thrust, inhibit_grip, disabled;
    int8_t drag, incline, slope_x, slope_y;
    uint8_t road_level;
} RnrHandling;

uint8_t rnr_vehicle_limit(unsigned base, int adjustment, unsigned percent);
/* 16 directions, scaled by 256. A heading has two steps per direction. */
int rnr_vehicle_sine(unsigned direction);
void rnr_vehicle_air_turn(RnrVehicle *car, int left);
void rnr_vehicle_steer(RnrVehicle *car, RnrDriveInput input, int airborne);
/* Returns whether this grip update caught a hard sideways slide. */
int rnr_vehicle_drive(RnrVehicle *car, RnrDriveInput input, RnrHandling road);

/* Integration runs separately. External forces can change velocity
   between the drive update and this step. Recovery targets are in
   whole pixels. Recovery returns true on reaching the target. */
int rnr_vehicle_recover(RnrVehicle *car, int16_t target_x, int16_t target_y);
void rnr_vehicle_integrate(RnrVehicle *car);

/* Landing checks use wrapped differences in height and vertical speed. */
typedef enum { RNR_AIR, RNR_SOFT, RNR_RISING, RNR_PAD, RNR_HARD } RnrLanding;
RnrLanding rnr_vehicle_landing(uint8_t height, uint8_t floor_z, uint8_t previous,
                               uint8_t current, uint8_t threshold, uint8_t tile);
int8_t rnr_vehicle_dampen(int8_t component);

#endif
