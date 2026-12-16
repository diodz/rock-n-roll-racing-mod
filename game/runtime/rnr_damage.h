#ifndef RNR_DAMAGE_H
#define RNR_DAMAGE_H

#include <stdint.h>

enum {
    RNR_HAZARD_DAMAGE = 2, RNR_TERRAIN_DAMAGE = 1, RNR_TERRAIN_DELAY = 3,
    RNR_WRECK_TICKS = 10
};

/* Contacts write the raw byte after each strike. Other impacts test for a
   wreck immediately, set the request flag and write the clamped value. */
typedef struct {
    uint8_t raw, underflow, hp, wreck;
} RnrDamage;

RnrDamage rnr_damage_hit(uint8_t hp, uint8_t amount);
uint8_t rnr_damage_lift(uint8_t velocity);
uint8_t rnr_damage_heading(uint8_t heading, unsigned turn);
int rnr_damage_wreck(uint8_t forced, uint8_t hp);
uint8_t rnr_damage_next_cue(uint8_t current);

#endif
