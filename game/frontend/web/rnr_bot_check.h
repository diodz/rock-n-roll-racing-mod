#ifndef RNR_BOT_CHECK_H
#define RNR_BOT_CHECK_H

#include "rnr_physics_check.h"

void rnr_bot_before_step(JSV10_2Machine *m);
#ifdef RNR_PHYSICS_CHECK
void rnr_bot_reset(void);
void rnr_bot_restored(void);
#endif

#endif
