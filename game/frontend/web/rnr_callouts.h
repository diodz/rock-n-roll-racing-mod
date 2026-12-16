#ifndef RNR_CALLOUTS_H
#define RNR_CALLOUTS_H

#include "rnr_mods.h"
#include "rnr_race.h"

/* Command IDs and decoder history only. Immutable samples are rebound
   from the approved library and driver pack when restoring a full save. */
typedef struct {
    int16_t history[4];
    uint16_t sample, phase, duck, cooldown;
    uint8_t enabled, name[4], rank[4], wrong, last_lap;
    uint8_t word, follow, pending_name, pending_phrase, priority, expiry;
} RnrCallouts;

void rnr_callouts_bind(const JSV10_2Machine *m, const RnrMods *mods);
void rnr_callouts_init(RnrCallouts *v, const JSV10_2Machine *m, const RnrMods *mods);
void rnr_callouts_place(RnrCallouts *v, const RnrRace *race, unsigned finish);
void rnr_callouts_podium(RnrCallouts *v, unsigned car, unsigned rank);
void rnr_callouts_tick(RnrCallouts *v, const RnrRace *r, const RnrRaceEvents *ev, int legacy);
void rnr_callouts_mix(RnrCallouts *v, int16_t *left, int16_t *right);

#endif
