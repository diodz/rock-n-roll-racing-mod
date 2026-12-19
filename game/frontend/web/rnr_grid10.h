#ifndef RNR_GRID10_H
#define RNR_GRID10_H

#include "rnr_mods.h"
#include "rnr_race.h"

/* Install once per game. Grid entry and checkpoint reload use the same table. */
int rnr_grid_damage(const uint8_t *data, size_t size);

/* Accept live races and the independent opening's recorded demo. */
int rnr_grid_eligible(const uint8_t *r);

/* The course loader owns the source data. Capture a value-only grid at
   entry, before the lights go green. A failed import leaves grid intact. */
int rnr_grid_import(RnrGrid *grid, const JSV10_2Machine *m, const RnrMods *mods,
                    const uint8_t profiles[4]);

#endif
