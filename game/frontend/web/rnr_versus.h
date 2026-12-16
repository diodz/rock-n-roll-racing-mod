#ifndef RNR_VERSUS_H
#define RNR_VERSUS_H

#include "rnr_callouts.h"
#include "rnr_shop.h"

/* The flow owns startup, race loading and return to the title. Positive
   actions advance exactly one menu tick, including during muted replay. */
enum { RNR_VS_GRID=-1, RNR_VS_TITLE=-2 };
void rnr_versus_begin(JSV10_2Machine *m, const RnrMods *mods, int results);
int rnr_versus_input(JSV10_2Machine *m, const RnrMods *mods, uint16_t a, uint16_t b);
int rnr_versus_advance(JSV10_2Machine *m, int action);
void rnr_versus_latch(uint8_t *r, const uint16_t held[4]);
void rnr_versus_mix(uint8_t *r, int16_t *left, int16_t *right);
int rnr_versus_active(const uint8_t *r);
int rnr_versus_valid(const uint8_t *r, unsigned count);
int rnr_versus_art(uint32_t *rgba, const uint8_t *store, const RnrAssets *assets, const uint8_t *r);

/* Private to the native flow. Stored by value in full WRAM checkpoints.
   The projections in the ordinary menu fields drive the same HD overlay. */
enum { RNR_VS_OFFSET=0x1fa00 };
typedef struct {
    uint8_t page, next, player, opponent;
    uint16_t held[2];
    uint32_t ticks;
    uint8_t slide, mandatory, animation, message, timer, prompt, focus, reserved;
    int8_t drivers[4];
    RnrCallouts voice;
} RnrVersus;
_Static_assert(sizeof(RnrVersus) <= 256, "Versus checkpoint exceeds scratch allocation");
RnrShopView rnr_versus_dealer(const uint8_t *r, const RnrVersus *v);

#endif
