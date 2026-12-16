#include "rnr_damage.h"

RnrDamage rnr_damage_hit(uint8_t hp, uint8_t amount) {
    uint8_t raw = (uint8_t)(hp - amount);
    /* The test is on the sign bit of the wrapped result, not the borrow. */
    uint8_t underflow = raw >> 7;
    uint8_t remaining = underflow ? 0 : raw;
    return (RnrDamage){raw, underflow, remaining, !remaining};
}

uint8_t rnr_damage_lift(uint8_t velocity) {
    return (uint8_t)(velocity + 10);
}

uint8_t rnr_damage_heading(uint8_t heading, unsigned turn) {
    return (uint8_t)((heading + turn) & 31);
}

int rnr_damage_wreck(uint8_t forced, uint8_t hp) {
    return forced || !hp;
}

uint8_t rnr_damage_next_cue(uint8_t current) {
    return (uint8_t)((current + 1) & 3);
}
