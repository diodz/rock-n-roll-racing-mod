#ifndef RNR_CONTENT_H
#define RNR_CONTENT_H

#include <stddef.h>
#include "rnr_track.h"

/* The first 36 IDs belong to the private library. Additional circuits have
   stable byte IDs shared by the browser, session rules and saved machine. */
enum { RNR_STOCK_LAST = 36, RNR_COURSE_SLOTS = 256, RNR_COURSE_VERSION = 1 };
typedef struct {
    uint8_t version, id, laps, length;
    const char *name;
    uint8_t route[64], checkpoints[15];
    uint8_t hill_count, hazard_count, pickup_count;
    struct { uint8_t cell, heights[7]; } hills[64];
    struct { uint8_t cell, slot, effect; } hazards[64];
    RnrTrackPickup pickups[RNR_TRACK_MAX_PICKUPS];
} RnrCourse;

typedef struct {
    uint8_t cells[64][16], next[64], checkpoints[16], start, offset;
} RnrCourseLayout;

const RnrCourse *rnr_extra_course(unsigned id);
int rnr_compile_course(const RnrCourse *course, RnrCourseLayout *out);
int rnr_install_course(const RnrCourse *course, uint8_t *ram);

static inline int rnr_known_course(unsigned id) {
    if (id <= RNR_STOCK_LAST) return id != 0;
#ifdef RNR_LIBRARY
    return rnr_extra_course(id) != NULL;
#else
    return 0;
#endif
}

#endif
