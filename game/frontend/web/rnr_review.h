#ifndef RNR_REVIEW_H
#define RNR_REVIEW_H
#include "rnr_mods.h"

enum { REVIEW_OVERVIEW, REVIEW_REPEAT, REVIEW_ADVANCE, REVIEW_SOLO,
       REVIEW_MANUAL, REVIEW_LAUNCH };

typedef struct RnrReview {
    uint16_t held[4], ticks, frame;
    uint8_t state, mode, page, cursor, player, humans, qualified, points[4], tour;
    uint8_t owner, promote, reserved[2];
} RnrReview;

int rnr_native_review(int value);
int rnr_review_active(void);
int rnr_launch_active(void);
int rnr_champion_active(void);
const RnrReview *rnr_review(void);
unsigned rnr_review_message(const RnrReview *v, const uint8_t *ram);
void rnr_review_restore(const RnrReview *saved);
int rnr_review_valid(const RnrReview *saved, const uint8_t *ram, const RnrMods *mods,
                     unsigned seats, unsigned tour, unsigned heroes, int champion);
int rnr_review_entering(const uint8_t *ram);
void rnr_review_transition(JSV10_2Machine *m, const RnrMods *mods, int entering);
void rnr_review_latch(const uint16_t held[4]);
int rnr_review_input(JSV10_2Machine *m, RnrMods *mods, uint16_t *a, uint16_t *b);
int rnr_review_advance(JSV10_2Machine *m, int action);
void rnr_review_step(JSV10_2Machine *m, RnrMods *mods);

#endif
