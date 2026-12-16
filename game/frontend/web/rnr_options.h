#ifndef RNR_OPTIONS_H
#define RNR_OPTIONS_H

#include "rnr_mods.h"

/* Shared by the career garage and Versus. The caller owns the parent
   menu and its fade. An input result of -1 returns control to it. */
void rnr_options_start(JSV10_2Machine *m, const RnrMods *mods, unsigned player, uint16_t held);
int rnr_options_input(JSV10_2Machine *m, const RnrMods *mods, uint16_t pad);
int rnr_options_advance(JSV10_2Machine *m, int action);
void rnr_options_latch(uint8_t *r, const uint16_t held[4]);
void rnr_options_mix(uint8_t *r, int16_t *left, int16_t *right);
int rnr_options_valid(const uint8_t *r, unsigned player);
int rnr_options_art(uint32_t *rgba, const uint8_t *store, const uint8_t *r);

#endif
