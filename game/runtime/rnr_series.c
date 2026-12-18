#include "rnr_series.h"
#include <string.h>

typedef struct {
    unsigned count;
    RnrRound rounds[RNR_SERIES_ROUNDS];
    RnrCourse courses[RNR_USER_COURSES];
    char names[RNR_USER_COURSES][32];
} Championship;
static Championship active;

int rnr_series_index(unsigned race) {
    return active.count ? (int)(race % active.count) : -1;
}

const RnrRound *rnr_series_race(unsigned race) {
    int index = rnr_series_index(race);
    return index >= 0 ? &active.rounds[index] : NULL;
}

static int custom(unsigned id) {
    return id >= RNR_USER_FIRST && id < RNR_USER_FIRST + RNR_USER_COURSES;
}

const RnrCourse *rnr_series_course(unsigned id) {
    if (!custom(id)) return rnr_extra_course(id);
    const RnrCourse *c = &active.courses[id - RNR_USER_FIRST];
    return c->id == id ? c : NULL;
}

unsigned rnr_series_planet(unsigned world, unsigned career) {
    /* Bonus worlds share driving physics with stock surfaces. Chile Central
       uses New Mojave. Never use a world ID as a ROM index. */
    static const uint8_t base[] = {0, 1, 2, 3, 4, 5, 2, 3, 4, 3};
    _Static_assert(sizeof base == RNR_WORLD_CHILE, "Check world IDs");
    if (world && world <= sizeof base) return base[world-1];
    return career < 6 ? career : 0;
}

/* RNS1 limits editor features to one per ordinary straight. Opposite
   orientations share the same projected centre on the 384 by 114 map. */
static int features(const RnrCourse *c, const RnrCourseLayout *layout) {
    static const uint8_t profile[7] = {0,1,2,3,2,1,0};
    for (unsigned i = 0; i < c->hill_count; ++i)
        if (memcmp(c->hills[i].heights, profile, sizeof profile)) return 0;
    for (unsigned i = 0; i < c->hazard_count; ++i)
        if (c->hazards[i].slot != 2 || c->hazards[i].effect != 1) return 0;
    for (unsigned i = 0; i < c->pickup_count; ++i) {
        RnrTrackPickup p = c->pickups[i];
        unsigned j;
        for (j = 1; j < c->length; ++j) {
            int cell = c->route[j], x = cell % 8, y = cell / 8;
            if (p.x != 190 + 24*(x-y) || p.y != 11 + 6*(x+y)) continue;
            const uint8_t *road = layout->cells[cell];
            if (road[0] > 5 || road[6] || road[14]) return 0;
            break;
        }
        if (j == c->length) return 0;
    }
    return 1;
}

/* Course header and all following fields are bytes except little-endian
   pickup X. Never cast a possibly unaligned packet to a C struct. */
static const uint8_t *read_course(Championship *s, const uint8_t *p, size_t left) {
    if (left < 7 || !custom(p[0])) return NULL;
    unsigned slot = p[0] - RNR_USER_FIRST, n = p[6];
    RnrCourse *c = &s->courses[slot];
    if (c->id || !n || n >= sizeof s->names[slot] || p[2] > 64 || p[3] > 64 ||
        p[4] > 64 || p[5] > RNR_TRACK_MAX_PICKUPS ||
        left < 7 + n + p[2] + 15 + 8*p[3] + 3*p[4] + 4*p[5]) return NULL;
    c->version = RNR_COURSE_VERSION;
    c->id = *p++;
    c->laps = *p++;
    c->length = *p++;
    c->hill_count = *p++;
    c->hazard_count = *p++;
    c->pickup_count = *p++;
    ++p; /* name length */
    for (unsigned i = 0; i < n; ++i) {
        unsigned v = *p++;
        if (!((v >= 'a' && v <= 'z') || (v >= 'A' && v <= 'Z') ||
              (v >= '0' && v <= '9') || (i && (v == '-' || v == ' ')))) return NULL;
        s->names[slot][i] = (char)v;
    }
    c->name = s->names[slot];
    memcpy(c->route, p, c->length);
    p += c->length;
    memcpy(c->checkpoints, p, 15);
    p += 15;
    for (unsigned i = 0; i < c->hill_count; ++i) {
        c->hills[i].cell = *p++;
        memcpy(c->hills[i].heights, p, 7);
        p += 7;
    }
    for (unsigned i = 0; i < c->hazard_count; ++i) {
        c->hazards[i].cell = *p++;
        c->hazards[i].slot = *p++;
        c->hazards[i].effect = *p++;
    }
    for (unsigned i = 0; i < c->pickup_count; ++i, p += 4)
        c->pickups[i] = (RnrTrackPickup){(uint16_t)(p[0] + 256*p[1]), p[2], p[3]};
    return p;
}

int rnr_series_set(const uint8_t *data, size_t size, const uint8_t *store, RnrCheckCourse check) {
    if (!data && !size) {
        memset(&active, 0, sizeof active);
        return 1;
    }
    if (!data || size < 6 || size > RNR_SERIES_BYTES || memcmp(data, "RNS1", 4) ||
        data[4] > RNR_USER_COURSES || !data[5] || data[5] > RNR_SERIES_ROUNDS ||
        size < 6u + 3u*data[5]) return 0;
    Championship next = {0};
    next.count = data[5];
    const uint8_t *p = data + 6, *end = data + size;
    for (unsigned i = 0; i < next.count; ++i, p += 3) {
        if (!p[0] || !p[1] || p[1] > 9 || p[2] > RNR_WORLD_CHILE) return 0;
        next.rounds[i] = (RnrRound){p[0], p[1], p[2]};
    }
    for (unsigned i = 0; i < data[4]; ++i) {
        p = read_course(&next, p, (size_t)(end-p));
        if (!p) return 0;
    }
    if (p != end) return 0;
    for (unsigned i = 0; i < next.count; ++i) {
        unsigned id = next.rounds[i].track;
        if (custom(id)) {
            if (!next.courses[id - RNR_USER_FIRST].id) return 0;
        } else if (id > RNR_STOCK_LAST && (id >= RNR_USER_FIRST || !rnr_extra_course(id))) {
            return 0;
        }
    }
    for (unsigned i = 0; i < RNR_USER_COURSES; ++i) {
        const RnrCourse *c = &next.courses[i];
        RnrCourseLayout layout;
        if (c->id && (!check || !rnr_compile_course(c, &layout) || !features(c, &layout) ||
                      !check(store, c, &layout))) return 0;
    }
    /* Publish only after every round and map passes. Rebase owned strings
       so neither the caller's packet nor this stack frame is retained. */
    active = next;
    for (unsigned i = 0; i < RNR_USER_COURSES; ++i)
        if (active.courses[i].id) active.courses[i].name = active.names[i];
    return 1;
}
