#ifndef RNR_FINISH_H
#define RNR_FINISH_H

#include <stdint.h>

/* The native game has zero, one or two controller ports in a race.
   The extra seats belong to the most recent input pass. */
unsigned rnr_finish_drivers(uint8_t ports, unsigned driving);
int rnr_finish_ready(unsigned drivers, const uint8_t laps[4], uint8_t first);
uint8_t rnr_finish_mask(uint8_t first, unsigned car, uint8_t laps, uint8_t hp);
int rnr_finish_delay_clear(uint8_t sampled_events);
uint8_t rnr_retired_rank(uint8_t order);

#endif
