#ifndef RNR_TOUR_H
#define RNR_TOUR_H

#include "rnr_career.h"

enum { RNR_POINTS_CUP = 1, RNR_WIN_CHASE = 2, RNR_TOUR_LIMIT = 12 };
enum { RNR_TOUR_WAIT, RNR_TOUR_GRID, RNR_TOUR_PODIUM };

/* Tour scoring follows seats across controller changes and promotions.
   Computer seats represent teams, with the currently active opponent's
   portrait. Points, like career points, are in hundreds. Bonus is dollars. */
typedef struct {
    uint32_t hero, points, wins, streak, bonus;
} RnrStanding;
typedef struct {
    uint32_t mode, target, races, winner; /* 1..4 winning seat; 0 until final */
    RnrStanding drivers[4];
    uint32_t humans, phase, leader, reserved;
} RnrTour;

/* One running game per browser module. All mutable fields are checkpointed. */
extern RnrTour rnr_tour_state;
int rnr_tour_start(unsigned mode, unsigned target);
int rnr_tour_valid(const RnrTour *v, unsigned heroes, int champion);
int rnr_tour_score(RnrTour *t, RnrCareer *c, uint8_t *ram, unsigned retired);
void rnr_tour_finish(RnrTour *t, RnrCareer *c);

#endif
