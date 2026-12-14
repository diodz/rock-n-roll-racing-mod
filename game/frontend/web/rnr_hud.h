#ifndef RNR_HUD_H
#define RNR_HUD_H

#include <stdint.h>
#include "rnr_raster.h"

/* Draw the native dashboard and publish its HD overlay data in the same pass.
   A negative max_hp selects the original armor formula. */
enum { RNR_HUD_WORDS = 13 };
void rnr_hud(RnrRaster *r, int car, int seats, int x, int y, int max_hp,
             int pickup, int32_t *out);

#endif
