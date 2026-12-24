#ifndef RNR_CAREER_H
#define RNR_CAREER_H

#include <stdint.h>

/* Fixed-width words, no pointers. JS translates this view for presentation
   and legacy saves. All money is in dollars, points in hundreds. */
typedef struct RnrCareerDriver {
    int32_t hero, model, paint; /* -1 until selected */
    uint32_t cash, levels[7], wins, races, points, total, bonus;
    uint32_t has_last, last_rank, last_prize, last_points, last_bonus;
} RnrCareerDriver; /* 21 words */

enum RnrCareerPage {
    RNR_PAGE_HERO, RNR_PAGE_CARS, RNR_PAGE_GARAGE, RNR_PAGE_PARTS, RNR_PAGE_READY
};
enum RnrCareerMessage {
    RNR_MSG_NONE, RNR_MSG_OWNED, RNR_MSG_FULL, RNR_MSG_NEED, RNR_MSG_REPLACE,
    RNR_MSG_CONFIRM, RNR_MSG_INSTALLED
};
typedef struct RnrCareerMenu {
    uint32_t page, choice, confirm, native, message, value;
    /* value = dollar amount for NEED / CONFIRM, part index for INSTALLED */
} RnrCareerMenu;

typedef struct RnrCareer {
    RnrCareerDriver drivers[2];
    RnrCareerMenu menus[2];
    uint32_t menu_count; /* 0 for no fallback garage */
    uint32_t has_round, planet, division, race, target, original_heroes[2];
    uint32_t entrants, pre_grid, native_count, turn, phase;
    int32_t results, champion; /* -1 when absent */
} RnrCareer; /* 69 words */

/* Constant for one ruleset. This does not travel with a checkpoint. */
typedef struct RnrCareerRules {
    uint32_t hero_count, starting_cash, prizes[4], prices[5], costs[4][3], charges[8], targets[6];
    uint32_t hidden; /* Human picker only. Never renumber the roster or its AI drivers. */
} RnrCareerRules;

void rnr_career_rules(RnrCareerRules *rules, const uint8_t *gameplay, unsigned hero_count);
int rnr_career_hide(RnrCareerRules *rules, uint32_t hidden);
unsigned rnr_career_player_limit(const RnrCareerRules *rules);
/* Ignore empty profile slots. */
static inline uint32_t rnr_hero_bit(unsigned id) {
    return id < 32 ? UINT32_C(1) << id : 0;
}
/* Return hero_count if no selection is possible. */
unsigned rnr_career_choice(const RnrCareerRules *rules, uint32_t taken, unsigned start, int delta);
void rnr_career_init(RnrCareer *c, const RnrCareerRules *rules);
int rnr_career_valid(const RnrCareer *c, const RnrCareerRules *rules);
uint32_t rnr_career_pack(const RnrCareerDriver *d);
void rnr_career_begin(RnrCareer *c, const RnrCareerRules *rules, unsigned seats, const uint8_t *ram);
void rnr_career_resize(RnrCareer *c, const RnrCareerRules *rules, unsigned seats, const uint8_t *ram);
int rnr_career_podium(const uint8_t *ram);
int rnr_career_complete(RnrCareer *c, const RnrCareerRules *rules, const uint8_t *ram, unsigned retired);
int rnr_career_navigate(RnrCareer *c, const RnrCareerRules *rules, unsigned index, uint16_t pressed);
int rnr_career_navigate_kit(RnrCareer *c, const RnrCareerRules *rules, unsigned index, uint16_t pressed, unsigned nitro);
void rnr_career_credit(const RnrCareer *c, uint8_t *menus);
void rnr_career_finish_turn(RnrCareer *c, const uint8_t *menus, unsigned car);

#endif
