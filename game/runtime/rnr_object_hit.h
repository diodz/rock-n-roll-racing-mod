#ifndef RNR_OBJECT_HIT_H
#define RNR_OBJECT_HIT_H

#include <stdint.h>

typedef struct {
    uint16_t x, y;
    uint8_t z, hp, laps;
} RnrObjectCar;

typedef struct { uint16_t x, y, z; } RnrObjectPoint;
extern const RnrObjectPoint RNR_HIT_NORMAL, RNR_HIT_REVERSE, RNR_HIT_WIDE;

typedef enum {
    RNR_HIT_OWNER, RNR_HIT_DISABLED, RNR_HIT_FINISHED,
    RNR_HIT_FAR_X, RNR_HIT_FAR_Y, RNR_HIT_FAR_Z, RNR_HIT_OVERLAP
} RnrObjectGate;

enum { RNR_HIT_NO_OWNER = 0xffff, RNR_HIT_NO_TARGET = 4 };

/* A candidate must still be racing. Owner is a whole word and may be an
   out-of-range marker for detached objects. */
RnrObjectGate rnr_object_eligible(unsigned seat, uint16_t owner, uint8_t hp, uint8_t laps);
uint16_t rnr_object_gap(uint16_t a, uint16_t b);
RnrObjectGate rnr_object_overlap(RnrObjectCar car, RnrObjectPoint object, RnrObjectPoint extent);
uint8_t rnr_object_reverse(uint8_t velocity);

/* Distance slots are filled separately. 0xffff excludes an ineligible car.
   Returns RNR_HIT_NO_TARGET if every slot is excluded. */
uint16_t rnr_object_distance(RnrObjectCar car, RnrObjectPoint object);
unsigned rnr_object_nearest(const uint16_t scores[4]);

#endif
