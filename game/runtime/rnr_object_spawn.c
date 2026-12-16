#include "rnr_object_spawn.h"

RnrObjectOrigin rnr_object_origin(const uint8_t *position, uint16_t offset, int trail) {
    unsigned whole = position[1] | (unsigned)position[2] << 8;
    /* A trail starts on a whole pixel. Other objects inherit the fractional
       part even if the signed offset wraps the whole coordinate. */
    return (RnrObjectOrigin){(uint16_t)(trail ? 0 : position[0] << 8),
                             (uint16_t)(whole + offset)};
}

uint16_t rnr_object_trail_velocity(uint8_t speed, int vertical) {
    /* The original shifts sign-extend a byte promoted to 8.8. These
       divisions are exact, including for negative speeds. */
    int value = speed < 128 ? speed : speed - 256;
    return (uint16_t)(value * (vertical ? 16 : 48));
}

uint16_t rnr_object_center_effect(uint16_t position, int vertical) {
    /* A 16-pixel sprite grows to 32. The camera doubles world X. */
    return (uint16_t)(position - (vertical ? 8 : 4));
}
