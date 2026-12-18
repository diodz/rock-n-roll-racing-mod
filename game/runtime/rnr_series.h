#ifndef RNR_SERIES_H
#define RNR_SERIES_H

#include "rnr_content.h"

enum {
    RNR_SERIES_MODE = 255, RNR_SERIES_ROUNDS = 12, RNR_SERIES_BYTES = 8192,
    RNR_USER_FIRST = 240, RNR_USER_COURSES = 8, RNR_WORLD_CHILE = 10
};
typedef struct {
    uint8_t track, laps, world;
} RnrRound;

/* One immutable registry per browser module. RnrMods stores the current
   round in the rollback slot independently of the career division. */
typedef int (*RnrCheckCourse)(const uint8_t *store, const RnrCourse *course,
                              const RnrCourseLayout *layout);
int rnr_series_set(const uint8_t *data, size_t size, const uint8_t *store, RnrCheckCourse check);
int rnr_series_index(unsigned race);
const RnrRound *rnr_series_race(unsigned race);
const RnrCourse *rnr_series_course(unsigned id);
unsigned rnr_series_planet(unsigned world, unsigned career);
int rnr_track_check_course(const uint8_t *store, const RnrCourse *course,
                           const RnrCourseLayout *layout);

#endif
