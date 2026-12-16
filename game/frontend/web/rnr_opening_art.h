#ifndef RNR_OPENING_ART_H
#define RNR_OPENING_ART_H

#include <stdint.h>

int rnr_title_drop(uint32_t *rgba, const uint8_t *store, unsigned light, int y);

/* The title backdrop fades by subtracting from 5-bit channels (light 31..0).
   Other pages use the normal 15..0 display brightness. */
int rnr_opening_art(uint32_t *rgba, const uint8_t *store, unsigned page, unsigned cursor,
                    int visible, unsigned light, unsigned choice, int locked, int *gold);

#endif
