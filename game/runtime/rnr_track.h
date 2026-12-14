#ifndef RNR_TRACK_H
#define RNR_TRACK_H

#include <stdint.h>

/* Scratch only. The final row is used by the scenery pass, not displayed. */
typedef struct {
    const uint8_t *bank;
    uint16_t back[115*96], front[115*96];
    unsigned markers[2];
    int failed;
} RnrTrack;

static inline uint16_t rnr_track_word(RnrTrack *map, unsigned address) {
    if (address < 0x8000 || address > 0xfffe) {
        map->failed = 1;
        return 0;
    }
    const uint8_t *p = map->bank + (address - 0x8000);
    return (uint16_t)(p[0] | (unsigned)p[1] << 8);
}

int rnr_track_roads(RnrTrack *map, const uint8_t *cells, unsigned terrain);
int rnr_track_stamp(RnrTrack *map, unsigned offset, unsigned record, unsigned flip);
unsigned rnr_track_decorate(RnrTrack *map, unsigned track, unsigned terrain);
unsigned rnr_track_random(uint8_t seed[10]);
int rnr_track_pickups(RnrTrack *map, const uint8_t *tables, const uint8_t *ram,
                      const uint8_t seed[10], uint8_t clones[2400]);

#ifdef RNR_LIBRARY
struct JSV10_2Machine;
void rnr_track_before_step(struct JSV10_2Machine *m);

/* Monotonic diagnostics. Read differences before and after a race setup.
   Neither the counters nor any pending prediction belong to a snapshot. */
enum {
    RNR_MAP_MATCH, RNR_MAP_MISMATCH, RNR_MAP_FAILURE,
    RNR_PICKUP_MATCH, RNR_PICKUP_MISMATCH, RNR_PICKUP_FAILURE,
    RNR_PICKUP_SKIPPED, RNR_MARKERS_NORMAL, RNR_MARKERS_ALTERNATE,
    RNR_CLONED_STRIPS, RNR_TRACK_STAT_COUNT
};
unsigned rnr_track_stats(unsigned key);
#endif

#endif
