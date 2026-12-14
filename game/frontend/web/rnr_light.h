#ifndef RNR_LIGHT_H
#define RNR_LIGHT_H

#include <stdint.h>

/* Keep in sync with web/race-light.js. Each view begins with a three-channel
   daylight multiplier and flags, followed by six floats per canvas primitive:
   kind, x, y, horizontal and vertical radii (or dot dimensions), opacity. */
enum {
    RNR_LIGHT_ON = 1, RNR_LIGHT_LOW = 2, RNR_LIGHT_HIGH = 4,
    RNR_LIGHT_REDUCE_MOTION = 8, RNR_LIGHT_REDUCE_FLASH = 16,
    RNR_LIGHT_PARTICLES = 96,
    RNR_LIGHT_FLOATS = 4 + 6 * (4 * 4 + RNR_LIGHT_PARTICLES)
};

void rnr_light_reset(void);
/* cars contains count visible 12-word vehicle records in drawing order.
   Returns the number of floats written. out must hold RNR_LIGHT_FLOATS. */
int rnr_light_prepare(float *out, int seat, int frame, int flags,
                      int planet, int track, int left, int top, int count,
                      const int32_t *cars);

#endif
