#ifndef RNR_RESULTS_ART_H
#define RNR_RESULTS_ART_H

#include "rnr_assets.h"

/* Frame zero is the first full-brightness tick. The HD layer and the
   classic picture use the same three independently sliding cards. */
int rnr_results_art(uint32_t *rgba, const uint8_t *store, const RnrAssets *assets,
                    const uint8_t *ram, const int8_t drivers[4], unsigned frame,
                    unsigned humans, unsigned retired);
void rnr_results_sprites(uint8_t *sprites, unsigned frame);

#endif
