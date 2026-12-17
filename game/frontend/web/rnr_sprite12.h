#ifndef RNR_SPRITE12_H
#define RNR_SPRITE12_H

#include "rnr_mods.h"

/* Bind the static race sprite banks after the grid has assigned a
   model and paint to all four drivers. Poses change in rnr_race_view. */
int rnr_sprite12(JSV10_2Machine *m, unsigned seats);
void rnr_garage_layout(JSV10_2Machine *m, const RnrMods *mods);

#endif
