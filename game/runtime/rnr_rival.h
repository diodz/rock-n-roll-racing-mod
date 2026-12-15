#ifndef RNR_RIVAL_H
#define RNR_RIVAL_H

#include <stdint.h>

/* One ordered actor/target pair. Route is the desired heading. Heading is
   where the car actually points. U and V are whole pixels inside the cell. */
typedef struct {
    uint8_t hp, laps, tile, cell, next, u, v, route, heading, cooldown, mode;
} RnrRivalCar;

typedef enum {
    RNR_RIVAL_ACTOR_DOWN, RNR_RIVAL_FINISHED, RNR_RIVAL_TARGET_DOWN,
    RNR_RIVAL_ACTOR_OFF, RNR_RIVAL_TARGET_OFF, RNR_RIVAL_BEND,
    RNR_RIVAL_LANE, RNR_RIVAL_OPPOSITE, RNR_RIVAL_FAR, RNR_RIVAL_IDLE,
    RNR_RIVAL_NEAR, RNR_RIVAL_FORWARD, RNR_RIVAL_FALLBACK, RNR_RIVAL_BOOST
} RnrRivalGate;

typedef struct {
    RnrRivalGate gate;
    uint8_t axis, delta, actor_dir, target_dir, actor_along, target_along;
    uint8_t side, distance;
} RnrRivalPlan;

RnrRivalPlan rnr_rival_plan(RnrRivalCar actor, RnrRivalCar target);
int rnr_rival_aligned(uint8_t heading);
/* A failed forward roll can lead to a second, independent fallback roll.
   The caller supplies one existing draw at a time. */
int rnr_rival_roll(RnrRivalGate gate, uint8_t draw);

int rnr_boost_ready(uint8_t mode, uint8_t stock);
uint8_t rnr_boost_cell(uint8_t current, uint8_t next);
int rnr_boost_tile(uint8_t tile);

#endif
