#include "rnr_air.h"

static int signed_speed(uint8_t velocity) {
    return velocity < 128 ? velocity : (int)velocity - 256;
}

int rnr_air_takeoff(uint8_t slope_speed, uint8_t velocity) {
    /* The sign test follows both the subtraction and the one-pixel
       allowance. A drop of exactly one pixel per tick keeps contact. */
    return (uint8_t)(slope_speed - velocity + 8) >= 128;
}

uint8_t rnr_air_launch_height(uint8_t floor_z, uint8_t prior_floor) {
    return floor_z >= prior_floor ? floor_z : prior_floor;
}

uint16_t rnr_air_delta(uint8_t velocity) {
    return (uint16_t)(signed_speed(velocity) * 32);
}

uint16_t rnr_air_integrate(uint16_t height, uint8_t velocity) {
    return (uint16_t)(height + rnr_air_delta(velocity));
}

uint8_t rnr_air_gravity(uint8_t velocity, uint8_t gravity) {
    return (uint8_t)(velocity - gravity);
}

int8_t rnr_air_clamp(uint8_t velocity) {
    int speed = signed_speed(velocity);
    return (int8_t)(speed < -32 ? -32 : speed > 32 ? 32 : speed);
}
