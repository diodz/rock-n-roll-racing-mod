#ifndef RNR_PODIUM_H
#define RNR_PODIUM_H
#include "rnr_callouts.h"

typedef struct RnrPodium {
    RnrCallouts voice;
    uint16_t held[4], frame;
    uint8_t state, humans, retired, reserved;
} RnrPodium;

/* Timings shared by the voice cues, native picture and HD overlay. */
static inline unsigned rnr_podium_start(unsigned rank) {
    static const unsigned first[] = {1,161,252};
    return first[rank];
}

unsigned rnr_podium_scores(uint8_t score[4], const uint8_t *ram, const RnrMenus *menus,
                           const uint8_t extra[2], unsigned seats);
int rnr_native_results(int value);
int rnr_results_enabled(void);
int rnr_results_active(void);
const RnrPodium *rnr_podium(void);
void rnr_podium_restore(const RnrPodium *saved);
int rnr_podium_valid(const RnrPodium *saved, const uint8_t *ram, unsigned seats);
int rnr_podium_entering(const uint8_t *ram);
void rnr_podium_transition(const JSV10_2Machine *m, const RnrMods *mods, int entering);
void rnr_podium_latch(const uint16_t held[4]);
int rnr_podium_input(JSV10_2Machine *m, const RnrMods *mods, uint16_t *a, uint16_t *b);
int rnr_podium_advance(JSV10_2Machine *m);
void rnr_podium_mix(int16_t *left, int16_t *right);
int rnr_podium_step(JSV10_2Machine *m, const RnrMods *mods);

#endif
