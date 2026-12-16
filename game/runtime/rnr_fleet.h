#ifndef RNR_FLEET_H
#define RNR_FLEET_H

#include "rnr_mods.h"

enum { RNR_FLEET_MAX = 8, RNR_FLEET_ROW = 15, RNR_FLEET_BYTES = 9 + RNR_FLEET_MAX * RNR_FLEET_ROW };

/* One immutable registration per browser ruleset. Zero selects the
   chassis as sold. Custom IDs are one-based, never stock table indices. */
int rnr_fleet_set(const uint8_t *data, size_t size);
unsigned rnr_fleet_gear(unsigned car, unsigned slot, unsigned fallback);
unsigned rnr_fleet_hp(unsigned car, unsigned level);
unsigned rnr_fleet_human_hp(const RnrMods *mods, const uint8_t *ram, unsigned car);
void rnr_fleet_grid(const RnrMods *mods, uint8_t *ram, unsigned car);
void rnr_fleet_step(const RnrMods *mods, JSV10_2Machine *m);

#endif
