#ifndef RNR_HOOK_H
#define RNR_HOOK_H

#include "rnr_race.h"

/* One ordinary object slot owns both ends, the winch timer and flight vector. */
int rnr_hook_ready(const RnrRace *race, unsigned seat);
int rnr_hook_aim(const RnrRace *race, const RnrGrid *grid, unsigned seat);
void rnr_hook_launch(RnrRaceObject *o, const RnrRaceCar *car, unsigned seat);
void rnr_hook_tick(RnrRace *race, const RnrGrid *grid, RnrRaceObject *o, RnrRaceEvents *events);
void rnr_hook_pull(RnrRace *race, const RnrGrid *grid, RnrRaceEvents *events);
void rnr_hook_jet(RnrRace *race, unsigned seat);
/* Return the shooter, or RNR_GRID_SEATS for an ordinary collision. */
unsigned rnr_hook_contact(RnrRace *race, unsigned a, unsigned b);
void rnr_hook_release(RnrRace *race, unsigned seat);

#endif
