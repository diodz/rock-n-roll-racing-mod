#ifndef RNR_PHYSICS_CHECK_H
#define RNR_PHYSICS_CHECK_H

#include "rnr_mods.h"

void rnr_physics_before_step(JSV10_2Machine *m, const RnrMods *mods, const uint8_t opponents[4]);

/* P3 and P4 retain their navigation state while a human drives. Use the
   seats latched on the input pass, even if the next pads arrived early. */
static inline int rnr_physics_automatic(const JSV10_2Machine *m, const RnrMods *mods, unsigned i) {
    return m->wram[0xe25+i] &&
           !(i >= 2 && i < mods->driving && rnr_mods_race_active(mods,m));
}

void rnr_navigation_before_step(JSV10_2Machine *m, const RnrMods *mods);
void rnr_elevation_before_step(JSV10_2Machine *m);
void rnr_lap_before_step(JSV10_2Machine *m);
void rnr_standings_before_step(JSV10_2Machine *m);
void rnr_finish_before_step(JSV10_2Machine *m, const RnrMods *mods);
void rnr_pickup_before_step(JSV10_2Machine *m, const RnrMods *mods);
void rnr_damage_before_step(JSV10_2Machine *m, const RnrMods *mods);
void rnr_respawn_before_step(JSV10_2Machine *m, const RnrMods *mods);
void rnr_object_motion_before_step(JSV10_2Machine *m, const RnrMods *mods);
void rnr_object_hit_before_step(JSV10_2Machine *m, const RnrMods *mods);
void rnr_object_life_before_step(JSV10_2Machine *m, const RnrMods *mods);
void rnr_object_spawn_before_step(JSV10_2Machine *m);
#ifdef RNR_PHYSICS_NATIVE
unsigned rnr_physics_object_step(JSV10_2Machine *m);
#endif
void rnr_opponent_drive(JSV10_2Machine *m, unsigned i, unsigned preset);
#ifdef RNR_PHYSICS_CHECK
enum { TEST_PAIR = 3, TEST_EXCHANGE, TEST_WALL, TEST_LANDING, TEST_DAMAGE, TEST_CLEAR,
       TEST_ROAD, TEST_FLIGHT, TEST_LAUNCH, TEST_PEDAL, TEST_RIVAL, TEST_BOOST,
       TEST_TURN, TEST_HEADING, TEST_CROSSING, TEST_GATE, TEST_LINE, TEST_LAP,
       TEST_LIVE_RANK, TEST_FINISH_RANK, TEST_PODIUM, TEST_WAIT_FINISH, TEST_DELAY, TEST_REVERSE,
       TEST_PICKUP, TEST_REPAIR, TEST_HEALTH, TEST_WRECK, TEST_RESPAWN, TEST_RECOVERY,
       TEST_OBJECT_X, TEST_OBJECT_HEIGHT, TEST_OBJECT_CONTACT, TEST_OBJECT_TARGET,
       TEST_OBJECT_LIFE, TEST_OBJECT_RELEASE, TEST_OBJECT_SPAWN, TEST_OBJECT_FRAME };
void rnr_opponent_reset(void);
void rnr_object_spawn_reset(void);
void rnr_object_count_slot(int live);
void rnr_object_count_axis(const JSV10_2Machine *m, unsigned pc, unsigned instructions);
void rnr_object_motion_reset(void);
void rnr_object_hit_reset(void);
void rnr_object_life_reset(void);
void rnr_pickup_reset(void);
void rnr_damage_reset(void);
void rnr_respawn_reset(void);
void rnr_lap_reset(void);
void rnr_standings_reset(void);
void rnr_finish_reset(void);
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
