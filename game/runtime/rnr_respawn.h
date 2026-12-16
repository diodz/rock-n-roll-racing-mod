#ifndef RNR_RESPAWN_H
#define RNR_RESPAWN_H

#include <stdint.h>

enum {
    RNR_WRECK_DELAY = 40, RNR_RETURN_DELAY = 4, RNR_RESTORE_CUE = 3,
    RNR_RETURN_HEIGHT = 16, RNR_RETURN_LIFT = 5, RNR_RETURN_DURATION = 600,
    RNR_FALL_TILE = 23, RNR_FALL_TICKS = 11, RNR_FALL_COOLDOWN = 5,
    RNR_DEBRIS_LIMIT = 19
};

/* Timers advance on the car update pass, independently of video frames. */
uint8_t rnr_respawn_tick(uint8_t returning, uint8_t laps, uint8_t delay);
uint8_t rnr_respawn_heading(uint8_t cell, uint8_t exit_cell);
uint8_t rnr_respawn_height(uint8_t floor, int airborne);

typedef struct {
    uint8_t remaining, vx, vy;
} RnrFall;

RnrFall rnr_fall_step(uint8_t remaining, uint8_t vx, uint8_t vy);

/* These take the existing random draws. A replay must not draw twice. */
uint8_t rnr_debris_pattern(uint8_t model, uint8_t draw);
uint16_t rnr_debris_velocity(uint8_t draw);
uint16_t rnr_debris_lift(uint8_t draw);

#endif
