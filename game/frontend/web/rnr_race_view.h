#ifndef RNR_RACE_VIEW_H
#define RNR_RACE_VIEW_H

#include "rnr_race.h"
#include "v10_2_machine.h"

/* Local pitch in steps of -4 to 4, positive lifts the nose. */
int rnr_race_pitch(const RnrRaceCar *car);

/* The target must be a fresh presentation copy of the prepared grid.
   Never pass the live machine or a previously projected frame. */
void rnr_race_view(JSV10_2Machine *target, const RnrGrid *grid, const RnrRace *race);

#endif
