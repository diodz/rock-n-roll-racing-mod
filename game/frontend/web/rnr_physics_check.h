#ifndef RNR_PHYSICS_CHECK_H
#define RNR_PHYSICS_CHECK_H

#include "rnr_mods.h"

void rnr_physics_before_step(JSV10_2Machine *m, const RnrMods *mods);

/* P3 and P4 retain their navigation state while a human drives. Use the
   seats latched on the input pass, even if the next pads arrived early. */
static inline int rnr_physics_automatic(const JSV10_2Machine *m, const RnrMods *mods, unsigned i) {
    return m->wram[0xe25+i] &&
           !(i >= 2 && i < mods->driving && rnr_mods_race_active(mods,m));
}

void rnr_navigation_before_step(JSV10_2Machine *m, const RnrMods *mods);
void rnr_elevation_before_step(JSV10_2Machine *m);
#ifdef RNR_PHYSICS_CHECK
enum { TEST_PAIR = 3, TEST_EXCHANGE, TEST_WALL, TEST_LANDING, TEST_DAMAGE, TEST_CLEAR,
       TEST_ROAD, TEST_FLIGHT, TEST_LAUNCH, TEST_PEDAL, TEST_RIVAL, TEST_BOOST,
       TEST_TURN, TEST_HEADING, TEST_CROSSING };
void rnr_navigation_reset(void);
void rnr_elevation_reset(void);
void rnr_physics_reset(void);
void rnr_physics_restored(void);
void rnr_physics_compare(const JSV10_2Machine *m, unsigned car, unsigned field,
                         int expected, int actual);
#ifdef RNR_PHYSICS_NATIVE
void rnr_elevation_count_shift(unsigned instructions);
void rnr_physics_count_shift(unsigned instructions);
int rnr_physics_test_consume(unsigned operation);
#endif
#else
/* Leave diagnostics and input overrides out of the release altogether. */
#define rnr_physics_compare(...) ((void)0)
#define rnr_physics_test_consume(operation) 0
#endif

#endif
