#ifndef RNR_EVENTS10_H
#define RNR_EVENTS10_H

#include "rnr_race.h"
#include <stddef.h>

/* Install a complete validated damage table, or use NULL,0 for defaults. */
int rnr_damage_table(uint8_t out[RNR_DAMAGE_COUNT], const uint8_t *data, size_t size);
enum { RNR_FIRE_REACH = 60, RNR_BURN_TICKS = 40 };
/* Offsets in isometric world units, with twice the resolution on Y. */
int rnr_flame_clear(const RnrGrid *grid, const RnrRaceCar *source, int dx, int dy);
void rnr_attack_credit(RnrRace *race, RnrRaceEvents *events, unsigned owner, unsigned victim);

/* Run after movement and before the checkpoint pass. All timers are in
   vehicle updates. The caller delivers the resulting per-seat masks once. */
void rnr_events_tick(RnrRace *race, const RnrGrid *grid, const uint16_t pads[4],
                     RnrRaceEvents *events);

#endif
