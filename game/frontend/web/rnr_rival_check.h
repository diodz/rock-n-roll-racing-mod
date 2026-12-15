#ifndef RNR_RIVAL_CHECK_H
#define RNR_RIVAL_CHECK_H

#include "rnr_physics_check.h"

void rnr_rival_before_step(JSV10_2Machine *m, const RnrMods *mods);
#ifdef RNR_PHYSICS_CHECK
void rnr_rival_reset(void);
#endif

#endif
