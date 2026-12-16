#ifndef RNR_MAP12_H
#define RNR_MAP12_H
#include "rnr_mods.h"

/* Planet is the resolved terrain, independent of career progression.
   A round's explicit lap count overrides the authored or stock count. */
int rnr_map12(JSV10_2Machine *m, const RnrMods *mods, unsigned planet,
              unsigned track, unsigned laps);
void rnr_map12_start(uint8_t *ram, unsigned seats);
#endif
