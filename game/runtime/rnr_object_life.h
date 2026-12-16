#ifndef RNR_OBJECT_LIFE_H
#define RNR_OBJECT_LIFE_H

#include <stdint.h>

enum {
    RNR_OBJECT_SLOTS = 24, RNR_EFFECT_LIMIT = 17,
    RNR_OBJECT_OPEN = 30, RNR_OBJECT_SPLIT = 20, RNR_OBJECT_CHILDREN = 3,
    RNR_OBJECT_UNOWNED = 9999, RNR_BADGE_TICKS = 20
};

/* Cosmetic effects leave room for other objects. The ordinary pool
   tests for equality and looks for the first free slot in ascending order. */
int rnr_object_full(uint16_t used, int cosmetic);

typedef struct {
    int expired, clear_owner, split;
} RnrObjectClock;

/* DEC runs on the original machine schedule. Its result is the time
   remaining on this pass, including when resuming in the middle of a pass. */
RnrObjectClock rnr_object_clock(uint16_t remaining);

uint16_t rnr_object_next_phase(uint16_t phase);
uint16_t rnr_object_smoke(unsigned stage);
uint16_t rnr_object_flash(unsigned stage, int short_flash);
uint16_t rnr_object_debris_index(uint16_t age);

typedef struct {
    int eligible, refresh, visible;
} RnrObjectBadge;

RnrObjectBadge rnr_object_badge(uint8_t health, uint8_t falling, uint8_t phase,
                               uint16_t timer, uint8_t previous, uint8_t rank, uint8_t tied);

#endif
