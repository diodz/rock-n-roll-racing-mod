#include "rnr_finish.h"

unsigned rnr_finish_drivers(uint8_t ports, unsigned driving) {
    if (ports != 2) return ports != 0;
    return driving == 3 || driving == 4 ? driving : 2;
}

int rnr_finish_ready(unsigned drivers, const uint8_t laps[4], uint8_t first) {
    if (!drivers) return first != 0;
    if (drivers > 4) return 0;
    for (unsigned car = 0; car < drivers; ++car)
        if (laps[car]) return 0;
    return 1;
}

/* The scan starts only while the mask is empty. Once started, every
   qualifying car on that pass joins the same first group. */
uint8_t rnr_finish_mask(uint8_t first, unsigned car, uint8_t laps, uint8_t hp) {
    if (car >= 4 || laps || !hp) return first;
    return (uint8_t)(first | (1u << car));
}

int rnr_finish_delay_clear(uint8_t sampled_events) {
    return sampled_events == 0;
}

uint8_t rnr_retired_rank(uint8_t order) {
    return order == 1 ? 3 : 2;
}
