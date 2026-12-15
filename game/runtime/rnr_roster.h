#ifndef RNR_ROSTER_H
#define RNR_ROSTER_H

#include "rnr_mods.h"

enum { RNR_HEROES = 7, RNR_PLANETS = 6, RNR_RIP = 13, RNR_SHRED = 14, RNR_ROSTER = 15 };

static inline unsigned rnr_roster_size(const RnrMods *mods) {
    return RNR_ROSTER + (mods->assets ? mods->assets->custom_count : 0u);
}

uint8_t rnr_voice(const JSV10_2Machine *m, unsigned id);
/* A nonzero byte address selects one display-only BG3 tile row. */
enum { RNR_HERO_COLUMNS = 15 };
unsigned rnr_hero_row(const JSV10_2Ppu *ppu, unsigned y, uint16_t tiles[RNR_HERO_COLUMNS]);
unsigned rnr_ability(unsigned id);
int rnr_roster_career(const uint8_t *r);
void rnr_roster_pickup(const RnrMods *mods, JSV10_2Machine *m, unsigned car, unsigned tile);
void rnr_roster_trophy(const RnrMods *mods, JSV10_2Machine *m);
void rnr_roster_menu(const RnrMods *mods, JSV10_2Machine *m);
void rnr_roster_grid(const RnrMods *mods, JSV10_2Machine *m);
void rnr_roster_podium(const RnrMods *mods, JSV10_2Machine *m);

#endif
