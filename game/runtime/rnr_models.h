#ifndef RNR_MODELS_H
#define RNR_MODELS_H

enum { RNR_HATCH = 5, RNR_MODEL_COUNT = 6 };

/* Pocket Rocket shares the Marauder price and base parts layout. */
static inline unsigned rnr_chassis(unsigned model) {
    return model == RNR_HATCH ? 3 : model;
}
#ifdef RNR_LIBRARY
int rnr_model_valid(unsigned model);
#else
static inline int rnr_model_valid(unsigned model) { return model < RNR_HATCH; }
#endif
#endif
