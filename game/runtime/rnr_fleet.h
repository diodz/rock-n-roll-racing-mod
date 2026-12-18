#ifndef RNR_FLEET_H
#define RNR_FLEET_H

#include "rnr_mods.h"
#include "rnr_models.h"

enum { RNR_FLEET_MAX = 8, RNR_FLEET_ROW = 15, RNR_MODEL_ROW = 12,
       RNR_FLEET_BYTES = 9 + RNR_FLEET_MAX * RNR_FLEET_ROW + RNR_MODEL_COUNT * RNR_MODEL_ROW };

/* One immutable registration per browser ruleset. Zero selects the
   chassis as sold. Custom IDs are one-based, never stock table indices. */
int rnr_fleet_set(const uint8_t *data, size_t size);
unsigned rnr_model_gear(unsigned model, unsigned slot, unsigned fallback);
unsigned rnr_model_hp(unsigned model, unsigned level);
unsigned rnr_model_capacity(unsigned model, unsigned slot);
unsigned rnr_model_paints(unsigned model);
/* Human inventory follows a Fleet design when assigned, otherwise the
   selected dealer model. Computer cars use rnr_model_* directly. */
unsigned rnr_dealer_gear(unsigned car, unsigned model, unsigned slot, unsigned fallback);
unsigned rnr_dealer_capacity(unsigned car, unsigned model, unsigned slot);
unsigned rnr_fleet_seat(const uint8_t *ram, unsigned car);
unsigned rnr_fleet_hp(unsigned car, unsigned level);
unsigned rnr_fleet_human_hp(const RnrMods *mods, const uint8_t *ram, unsigned car);
void rnr_fleet_grid(const RnrMods *mods, uint8_t *ram, unsigned car);
void rnr_fleet_step(const RnrMods *mods, JSV10_2Machine *m);

#endif
