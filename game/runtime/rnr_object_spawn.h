#ifndef RNR_OBJECT_SPAWN_H
#define RNR_OBJECT_SPAWN_H

#include <stdint.h>

/* Live object positions use four bytes, with a reserved low byte before
   the fraction. Each pair is stored on a separate timed step. */
typedef struct {
    uint16_t fraction, whole;
} RnrObjectOrigin;

RnrObjectOrigin rnr_object_origin(const uint8_t *position, uint16_t offset, int trail);
uint16_t rnr_object_trail_velocity(uint8_t speed, int vertical);
uint16_t rnr_object_center_effect(uint16_t position, int vertical);

#endif
