#ifndef RNR_CHILE_H
#define RNR_CHILE_H

#include "rnr_raster.h"

/* A presentation-only region number shared by every seat this frame. */
int rnr_chile_prepare(RnrRaster *r, const char *course);
void rnr_chile_draw(RnrRaster *r, int region, int left, int top);

#endif
