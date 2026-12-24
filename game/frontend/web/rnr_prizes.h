#ifndef RNR_PRIZES_H
#define RNR_PRIZES_H

#include "rnr_mods.h"

enum {
    RNR_PRIZE_CASH, RNR_PRIZE_STEAL, RNR_PRIZE_WEAPONS, RNR_PRIZE_NITRO,
    RNR_PRIZE_ARMOR, RNR_PRIZE_35K, RNR_PRIZE_50K, RNR_PRIZE_COUNT
};

/* Zero-based human seats. Both calls follow the ordinary race payouts. */
unsigned rnr_prize_choices(const uint8_t *r, const RnrMods *mods, unsigned player,
                           unsigned leader, uint8_t prizes[5], uint32_t *steal);
int rnr_prize_award(uint8_t *r, RnrMods *mods, unsigned player, unsigned leader, unsigned prize);
/* Bit 0 for guns, bit 1 for Jump Jets, only for actual upgrades. */
unsigned rnr_prize_weapons(const uint8_t *r, const RnrMods *mods, unsigned seat);

/* Ask before awarding. Three means no eligible button. */
unsigned rnr_prize_nitro_slot(const uint8_t *r, const RnrMods *mods, unsigned seat);
void rnr_prize_grid_nitro(uint8_t *r, unsigned seat, unsigned slot);

#endif
