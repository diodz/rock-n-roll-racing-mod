#ifndef RNR_GARAGE_ART_H
#define RNR_GARAGE_ART_H

#include "rnr_assets.h"

/* Draw the hub from the profile staged for this turn. The presentation
   clock is supplied by the native menu, including after a restore. */
int rnr_garage_art(uint32_t *rgba, const uint8_t *store, const RnrAssets *assets,
                   const uint8_t *ram, unsigned player, unsigned rival,
                   unsigned cursor, unsigned frame);
void rnr_garage_sprites(uint8_t *sprites, const uint8_t *ram, unsigned frame);

int rnr_garage_portrait(uint8_t *screen, uint8_t *palette, const uint8_t *store,
                        const RnrAssets *assets, unsigned hero, const uint8_t *obj);
#endif
