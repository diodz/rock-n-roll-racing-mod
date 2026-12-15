#ifndef RNR_CONTACT_H
#define RNR_CONTACT_H

#include "rnr_physics_check.h"

void rnr_contact_before_step(JSV10_2Machine *m);
#ifdef RNR_PHYSICS_CHECK
enum { TEST_PAIR = 3, TEST_EXCHANGE, TEST_WALL, TEST_LANDING, TEST_DAMAGE, TEST_CLEAR };
void rnr_contact_reset(void);
void rnr_contact_restored(void);
#endif

#endif
