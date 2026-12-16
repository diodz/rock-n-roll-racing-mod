#include "rnr_object_motion.h"

uint32_t rnr_object_coordinate(uint32_t position, uint16_t velocity) {
    uint32_t delta = velocity;
    if (velocity & 0x8000) delta |= 0xff0000;
    return (position + delta) & 0xffffff;
}

static int signed_byte(uint8_t v) {
    return v < 128 ? v : v - 256;
}

uint16_t rnr_object_track(uint16_t position, uint16_t target, uint16_t velocity, int y_axis) {
    /* Predict one whole-pixel step and approach the target's center by
       one unit of speed. The byte wraps before the axis-specific limit. */
    int speed = signed_byte((uint8_t)(velocity >> 8));
    uint16_t delta = (uint16_t)(target + 12 - position - speed);
    int next = signed_byte((uint8_t)(speed + (delta >= 0x8000 ? -1 : delta != 0)));
    int limit = y_axis ? 5 : 10;
    if (next > limit) next = limit;
    if (next < -limit) next = -limit;
    return (uint16_t)(next * 256);
}

RnrObjectHeight rnr_object_elevate(uint16_t height, uint16_t velocity) {
    uint16_t sum = (uint16_t)(height + velocity);
    if (sum & 0x8000) return (RnrObjectHeight){0,1};
    return (RnrObjectHeight){sum,0};
}

RnrObjectHeight rnr_object_clearance(uint16_t height, uint16_t floor, uint16_t margin) {
    /* Descend by margin-1 without crossing the first unit above the
       sampled road. The signed test precedes the unsigned comparison. */
    uint16_t gap = (uint16_t)(height - floor);
    if ((gap & 0x8000) || gap < margin)
        return (RnrObjectHeight){(uint16_t)(floor+1),1};
    return (RnrObjectHeight){(uint16_t)(height-margin+1),0};
}

RnrObjectContact rnr_object_contact(uint16_t height, uint16_t floor, uint16_t bounced) {
    if (height > floor) return RNR_OBJECT_AIR;
    return bounced ? RNR_OBJECT_REST : RNR_OBJECT_BOUNCE;
}

uint16_t rnr_object_gravity(uint16_t velocity) {
    return (uint16_t)(velocity - 2);
}

uint16_t rnr_object_bounce(uint16_t velocity) {
    /* The logical shift follows a wrapping word negation. */
    return (uint16_t)(0 - velocity) >> 1;
}
