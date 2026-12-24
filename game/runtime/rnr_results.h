#ifndef RNR_RESULTS_H
#define RNR_RESULTS_H

#include "rnr_career.h"

/* Called at the confirmed podium exit. The first two wallets and career
   totals are packed decimal, unlike the two extra seats in RnrCareer.
   Payment is all-or-nothing. The owner of the podium consumes the exit. */
int rnr_results_pay(uint8_t *ram, const RnrCareerRules *rules);

/* Divisions count races from zero. After the last race the review needs
   the old index. Return 1 for another race, 0 for review, -1 on bad data. */
unsigned rnr_results_length(unsigned planet);
unsigned rnr_results_worlds(unsigned difficulty);
int rnr_results_next(uint8_t *ram);
int rnr_results_final(unsigned planet, unsigned division, unsigned difficulty);

/* Scores are in hundreds of points. A single bit in a two-driver result
   identifies the player to offer a solo continuation. A team qualifies
   together. At the trophy, ties go to the earlier participating seat. */
unsigned rnr_results_qualified(const uint8_t points[4], unsigned humans, unsigned target, int tour);
unsigned rnr_results_leader(const uint8_t points[4], unsigned entrants);

/* Called when promotion is accepted. Return zero on invalid input. */
int rnr_results_advance(uint8_t *ram, int single_division);

#endif
