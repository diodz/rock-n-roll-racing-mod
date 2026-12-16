#ifndef RNR_DRIVER_ART_H
#define RNR_DRIVER_ART_H

#include "rnr_assets.h"

/* Presentation only. The browser's HD layer reads the same RGBA frame
   and home-planet ramps regardless of the selected career engine. */
int rnr_driver_art(uint32_t *rgba, const uint8_t *store, const RnrAssets *assets,
                   unsigned hero, unsigned player, unsigned brightness, int left, unsigned frame);
void rnr_driver_palettes(const uint8_t *store, uint8_t *globe, uint8_t *earth);
int rnr_planet_art(uint32_t *rgba, const uint8_t *store, const RnrAssets *assets,
                   unsigned planet, unsigned brightness, int left, unsigned frame);

#endif
