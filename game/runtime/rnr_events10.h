#ifndef RNR_EVENTS10_H
#define RNR_EVENTS10_H

#include "rnr_race.h"
#include <stddef.h>

/* Install a complete validated damage table, or use NULL,0 for defaults. */
int rnr_damage_table(uint8_t out[RNR_DAMAGE_COUNT], const uint8_t *data, size_t size);
void rnr_attack_credit(RnrRace *race, RnrRaceEvents *events, unsigned owner, unsigned victim);

/* Run after movement and before the checkpoint pass. All timers are in
   vehicle updates. The caller delivers the resulting per-seat masks once. */
void rnr_events_tick(RnrRace *race, const RnrGrid *grid, const uint16_t pads[4],
                     RnrRaceEvents *events);

#endif
