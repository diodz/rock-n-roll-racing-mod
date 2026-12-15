#ifndef RNR_PHYSICS_CHECK_H
#define RNR_PHYSICS_CHECK_H

#include "rnr_mods.h"

void rnr_physics_before_step(JSV10_2Machine *m, const RnrMods *mods);
#ifdef RNR_PHYSICS_CHECK
void rnr_physics_reset(void);
void rnr_physics_restored(void);
void rnr_physics_compare(const JSV10_2Machine *m, unsigned car, unsigned field,
                         int expected, int actual);
#ifdef RNR_PHYSICS_NATIVE
void rnr_physics_count_shift(unsigned instructions);
int rnr_physics_test_consume(unsigned operation);
#endif
#else
/* Leave diagnostics and input overrides out of the release altogether. */
#define rnr_physics_compare(...) ((void)0)
#define rnr_physics_test_consume(operation) 0
#endif

#endif
