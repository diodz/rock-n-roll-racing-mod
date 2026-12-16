#ifndef RNR_MOTION10_H
#define RNR_MOTION10_H

#include "rnr_race.h"

RnrTerrain rnr_motion_road(const RnrGrid *g, const RnrVehicle *v);
void rnr_motion_init(RnrRace *race, const RnrGrid *g);
/* One physics update. The race clock supplies the already combined inputs. */
void rnr_motion_tick(RnrRace *race, const RnrGrid *g, const uint16_t pads[4], RnrRaceEvents *events);

#endif
