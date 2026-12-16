#ifndef RNR_STANDINGS_H
#define RNR_STANDINGS_H

#include <stdint.h>

enum { RNR_NO_CAR = 4 };

/* In the race, equal progress can share a place. On the podium, each
   place belongs to exactly one car, including those that did not finish. */
uint8_t rnr_live_rank(unsigned car, const uint8_t gates[4], const uint8_t elapsed[4]);
int rnr_new_finisher(uint8_t previous_laps, uint8_t remaining_laps);
int rnr_place_taken(uint8_t place, const uint8_t finish[4]);
uint8_t rnr_fill_car(const uint8_t finish[4], const uint8_t cursor[4]);

/* Return the car at each place. Reject incomplete or duplicate results. */
int rnr_invert_standings(const uint8_t ranks[4], uint8_t cars[4]);

#endif
