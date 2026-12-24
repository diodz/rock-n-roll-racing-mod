#ifndef RNR_MOTION10_H
#define RNR_MOTION10_H

#include "rnr_race.h"

RnrTerrain rnr_motion_road(const RnrGrid *g, const RnrVehicle *v);
int rnr_motion_clear(const RnrGrid *g, RnrTerrain road);
void rnr_motion_init(RnrRace *race, const RnrGrid *g);
void rnr_motion_jet(RnrRaceCar *car);
int rnr_motion_jump_clear(const RnrRace *race, const RnrGrid *g, unsigned seat, int evade);
/* Complete the finisher's jump and coast without changing the result. */
void rnr_motion_coast(RnrRace *race, const RnrGrid *g, unsigned seat);
/* One physics update. The race clock supplies the already combined inputs. */
void rnr_motion_tick(RnrRace *race, const RnrGrid *g, const uint16_t pads[4], RnrRaceEvents *events);

#endif
