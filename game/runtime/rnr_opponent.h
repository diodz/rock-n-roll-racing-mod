#ifndef RNR_OPPONENT_H
#define RNR_OPPONENT_H

#include <stdint.h>

/* Positions are in the road grid's 192-unit cells. Velocities and speed
   are signed vehicle values before projection onto the grid axes. */
typedef struct {
    uint8_t cell, u, v, previous, next, heading;
    int8_t speed, vx, vy;
    uint8_t hp, laps, checkpoint, elapsed, air, slip;
} RnrOpponentCar;

typedef struct {
    uint8_t seat, preset;
    const uint8_t *tiles;   /* 64 cells of 16 bytes, first byte is shape */
    const uint8_t *exits;   /* one next-cell index per grid square */
    const uint8_t *markers; /* ordered checkpoint list, up to 15 + end */
    RnrOpponentCar cars[4];
} RnrOpponentInput;

typedef struct {
    uint8_t active, heading, throttle, brake, left, right;
    uint8_t target_speed, passing, avoiding, corner;
} RnrOpponentOutput;

/* 0 leaves the original driver alone. Otherwise preset is 1 + 3*style +
   intelligence. Styles are balanced, cautious and aggressive respectively.
   The caller retains ownership checks, recovery and the start/finish gates. */
RnrOpponentOutput rnr_opponent_plan(const RnrOpponentInput *input);

#endif
