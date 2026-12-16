#include "rnr_standings.h"

uint8_t rnr_live_rank(unsigned car, const uint8_t gates[4], const uint8_t elapsed[4]) {
    uint8_t rank = 0;
    /* More time since reaching the same gate means arriving there first.
       Both counters are unsigned. A tie contributes to neither rank. */
    for (unsigned other = 0; other < 4; ++other) {
        if (gates[other] > gates[car] ||
            (gates[other] == gates[car] && elapsed[other] > elapsed[car]))
            ++rank;
    }
    return rank;
}

int rnr_new_finisher(uint8_t previous_laps, uint8_t remaining_laps) {
    return previous_laps && !remaining_laps;
}

int rnr_place_taken(uint8_t place, const uint8_t finish[4]) {
    for (unsigned i = 0; i < 4; ++i)
        if (finish[i] == place) return 1;
    return 0;
}

uint8_t rnr_fill_car(const uint8_t finish[4], const uint8_t cursor[4]) {
    /* Keep every assigned place, including retirements. The fallback uses
       only the current lap's checkpoint cursor. Lower car index wins ties. */
    uint8_t best = RNR_NO_CAR;
    for (uint8_t i = 0; i < 4; ++i) {
        if (finish[i] < 4) continue;
        if (best == RNR_NO_CAR || cursor[i] > cursor[best]) best = i;
    }
    return best;
}

int rnr_invert_standings(const uint8_t ranks[4], uint8_t cars[4]) {
    unsigned seen = 0;
    for (unsigned i = 0; i < 4; ++i) {
        unsigned rank = ranks[i];
        if (rank >= 4 || (seen & (1u << rank))) return 0;
        seen |= 1u << rank;
        cars[rank] = (uint8_t)i;
    }
    return 1;
}
