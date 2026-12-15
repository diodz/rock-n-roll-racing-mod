#ifndef RNR_PAIR_H
#define RNR_PAIR_H

#include <stdint.h>

/* Car contacts use whole pixels and the raw, unsigned speed byte. The caller
   counts cooldowns down once before visiting pairs in ascending seat order. */
typedef struct {
    int16_t x, y;
    uint8_t z, cooldown, hp, laps, speed, mass, heading;
    int8_t vx, vy;
    uint8_t slip;
} RnrPairCar;

typedef enum {
    RNR_PAIR_COOLDOWN = 1, RNR_PAIR_HP_A, RNR_PAIR_HP_B,
    RNR_PAIR_LAPS_A, RNR_PAIR_LAPS_B, RNR_PAIR_X, RNR_PAIR_Y,
    RNR_PAIR_Z, RNR_PAIR_CONTACT
} RnrPairGate;

enum { RNR_PAIR_HOLD = 15, RNR_PAIR_SLIP = 10, RNR_PAIR_NUDGE = 2 };
typedef struct { int8_t a, b; } RnrPairAxis;
typedef struct { uint8_t hp, heading; } RnrPairHit;

/* Return the first rejection or RNR_PAIR_CONTACT. */
RnrPairGate rnr_pair_gate(RnrPairCar a, RnrPairCar b);
/* Return the protected car index (0 for A, 1 for B). */
unsigned rnr_pair_priority(uint8_t sa, uint8_t sb);
/* Axis exchange precedes the final separation nudge. Only the horizontal
   velocity change determines the severity offset (0, 2 or 4). */
RnrPairAxis rnr_pair_axis(int8_t va, int8_t vb, uint8_t ma, uint8_t mb);
unsigned rnr_pair_severity(int8_t before, int8_t after);
RnrPairHit rnr_pair_hit(uint8_t hp, uint8_t heading, unsigned severity, int protected_car);
void rnr_pair_resolve(RnrPairCar *a, RnrPairCar *b);

#endif
