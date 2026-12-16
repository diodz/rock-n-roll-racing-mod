#ifndef RNR_GRID12_H
#define RNR_GRID12_H

#include "rnr_mods.h"

/* Start an independent race from the current garage or demonstration. */
int rnr_grid12(JSV10_2Machine *m, RnrMods *mods, const uint8_t profiles[4],
               unsigned vs, unsigned demo);

#endif
