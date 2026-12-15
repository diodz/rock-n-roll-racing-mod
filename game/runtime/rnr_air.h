#ifndef RNR_AIR_H
#define RNR_AIR_H

#include <stdint.h>

/* Heights are wrapped 8.8 values. Vertical speeds are signed bytes in
   eighths of a pixel per tick, kept in byte form until the final clamp. */
enum { RNR_AIR_LAUNCH_FRACTION = 255 };

/* Only check for takeoff while grounded. Launch from the higher surface. */
int rnr_air_takeoff(uint8_t slope_speed, uint8_t velocity);
uint8_t rnr_air_launch_height(uint8_t floor_z, uint8_t prior_floor);

/* Move first, then apply gravity. Landing uses the unclamped velocity. */
uint16_t rnr_air_delta(uint8_t velocity);
uint16_t rnr_air_integrate(uint16_t height, uint8_t velocity);
uint8_t rnr_air_gravity(uint8_t velocity, uint8_t gravity);
int8_t rnr_air_clamp(uint8_t velocity);

#endif
