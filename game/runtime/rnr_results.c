#include "rnr_results.h"
#include "rnr_standings.h"
#include <string.h>

/* The compatibility save holds four decimal pairs per wallet, and two
   per cumulative score, least significant pair first. Validate both
   seats before writing either. Addition wraps at the stored width. */
static int decimal_valid(const uint8_t *p, unsigned size) {
    for (unsigned i = 0; i < size; ++i)
        if ((p[i] & 15) > 9 || (p[i] >> 4) > 9) return 0;
    return 1;
}

static void credit(uint8_t *p, unsigned size, unsigned value) {
    for (unsigned i = 0; i < size; ++i) {
        value += 10u * (p[i] >> 4) + (p[i] & 15);
        p[i] = (uint8_t)(((value / 10 % 10) << 4) | (value % 10));
        value /= 100;
    }
}

int rnr_results_pay(uint8_t *ram, const RnrCareerRules *rules) {
    static const uint8_t points[] = {4,2,1,0};
    uint8_t order[4];
    if (!ram || !rules || ram[0x255] || ram[0x31c] || ram[0xf0e] ||
        !rnr_invert_standings(ram + 0xc39, order)) return 0;
    unsigned players = ram[0xbff];
    if (!players || players > 2 || (players == 2 && ram[0x33b])) return 0;
    for (unsigned i = 0; i < players; ++i) {
        unsigned rank = ram[0xc39+i];
        if (!decimal_valid(ram + 0xe06 + 4*i, 4) ||
            !decimal_valid(ram + 0x2ac + 2*i, 2) ||
            ram[0x2a8+i] + points[rank] > 56 || rules->prizes[rank] > 99000) return 0;
    }
    for (unsigned i = 0; i < players; ++i) {
        unsigned rank = ram[0xc39+i];
        /* Match the official result used by extra seats and championships.
           Retirement preserves the placement, but forfeits the cash prize.
           In-race rewards and streak bonuses have already been credited. */
        ram[0x2a8+i] += points[rank];
        credit(ram + 0x2ac + 2*i, 2, points[rank]);
        if (ram[0xe1c+i]) continue;
        uint8_t *wallet = ram + 0xe06 + 4*i;
        credit(wallet, 4, rules->prizes[rank]);
        if (rank < 3) memcpy(ram + 0x13bb, wallet, 4);
    }
    return 1;
}

unsigned rnr_results_length(unsigned planet) {
    static const uint8_t races[] = {8,10,12,14,14,14};
    return planet < sizeof races ? races[planet] : 0;
}

int rnr_results_next(uint8_t *ram) {
    if (!ram) return -1;
    unsigned length = rnr_results_length(ram[0x299]);
    if (ram[0x29b] >= length) return -1;
    if (ram[0x29b] + 1u == length) return 0;
    ++ram[0x29b];
    return 1;
}

unsigned rnr_results_worlds(unsigned difficulty) {
    static const uint8_t worlds[] = {3,5,6};
    return difficulty < sizeof worlds ? worlds[difficulty] : 0;
}

int rnr_results_final(unsigned planet, unsigned division, unsigned difficulty) {
    unsigned worlds = rnr_results_worlds(difficulty);
    return worlds && division == 0 && planet == worlds-1;
}

unsigned rnr_results_qualified(const uint8_t points[4], unsigned humans, unsigned target, int tour) {
    if (!points || humans < 1 || humans > 4) return 0;
    unsigned all = (1u << humans) - 1;
    if (tour) return all;
    if (!target) return 0;
    unsigned mask = 0;
    for (unsigned i = 0; i < humans; ++i)
        if (points[i] >= target) mask |= 1u << i;
    return humans > 2 && mask ? all : mask;
}

unsigned rnr_results_leader(const uint8_t points[4], unsigned entrants) {
    if (!points || entrants < 1 || entrants > 4) return RNR_NO_CAR;
    unsigned winner = 0;
    for (unsigned i = 1; i < entrants; ++i)
        if (points[i] > points[winner]) winner = i;
    return winner;
}

int rnr_results_advance(uint8_t *ram, int single_division) {
    if (!ram || ram[0x299] >= 6 || ram[0x29a] > 1 || (single_division && ram[0x29a])) return 0;
    /* A is the only division in new careers. Legacy careers start in B.
       A recorded trophy selects the Hall of Heroes instead of travel. */
    if (!ram[0x29a])
        ram[0x299] = ram[0x26f] < 128 ? 6 : ram[0x299] + 1;
    if (!single_division) ram[0x29a] ^= 1;
    ram[0x29b] = 0;
    return 1;
}
