#ifndef RNR_REVIEW_ART_H
#define RNR_REVIEW_ART_H

#include "rnr_review.h"

int rnr_review_art(uint32_t *rgba, const uint8_t *store, const RnrAssets *assets,
                   const uint8_t *ram, const RnrReview *v);
int rnr_champion_art(uint32_t *rgba, const uint8_t *store, const RnrAssets *assets,
                     unsigned hero, unsigned light);
#endif
