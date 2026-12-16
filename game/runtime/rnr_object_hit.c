#include "rnr_object_hit.h"

const RnrObjectPoint RNR_HIT_NORMAL = {16,20,10};
const RnrObjectPoint RNR_HIT_REVERSE = {4,4,4};
const RnrObjectPoint RNR_HIT_WIDE = {24,30,15};

RnrObjectGate rnr_object_eligible(unsigned seat, uint16_t owner, uint8_t hp, uint8_t laps) {
    if (seat == owner) return RNR_HIT_OWNER;
    if (!hp) return RNR_HIT_DISABLED;
    if (!laps) return RNR_HIT_FINISHED;
    return RNR_HIT_OVERLAP;
}

uint16_t rnr_object_gap(uint16_t a, uint16_t b) {
    /* Subtract before taking the magnitude. Coordinates can cross zero,
       and the magnitude of the most negative word remains 0x8000. */
    uint16_t difference = (uint16_t)(a - b);
    return difference & 0x8000 ? (uint16_t)(0 - difference) : difference;
}

RnrObjectGate rnr_object_overlap(RnrObjectCar car, RnrObjectPoint object, RnrObjectPoint extent) {
    if (rnr_object_gap((uint16_t)(car.x + 8),object.x) >= extent.x) return RNR_HIT_FAR_X;
    if (rnr_object_gap((uint16_t)(car.y + 12),object.y) >= extent.y) return RNR_HIT_FAR_Y;
    if (rnr_object_gap(car.z,object.z) >= extent.z) return RNR_HIT_FAR_Z;
    return RNR_HIT_OVERLAP;
}

uint8_t rnr_object_reverse(uint8_t velocity) {
    return (uint8_t)(0 - velocity);
}

uint16_t rnr_object_distance(RnrObjectCar car, RnrObjectPoint object) {
    /* Selection uses the unshifted origin on the ground plane. */
    return (uint16_t)(rnr_object_gap(car.x,object.x) + rnr_object_gap(car.y,object.y));
}

unsigned rnr_object_nearest(const uint16_t scores[4]) {
    unsigned best = 0;
    for (unsigned i = 1; i < 4; ++i) {
        /* A tie advances to the later driver. */
        if (scores[i] <= scores[best]) best = i;
    }
    return scores[best] == 0xffff ? RNR_HIT_NO_TARGET : best;
}
