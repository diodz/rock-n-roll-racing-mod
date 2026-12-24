#ifndef RNR_WHEEL_H
#define RNR_WHEEL_H
#include "rnr_mods.h"

enum { WHEEL_SCREEN=36, WHEEL_READY=1, WHEEL_SPIN, WHEEL_WON };
enum { WHEEL_GARAGE=1, WHEEL_REVIEW, WHEEL_HALL };

/* Shared display projection, read by prizeView in web/new-game.js. */
typedef struct {
    uint32_t cash;
    uint16_t frame;
    uint8_t phase, player, leader, count, winner, prizes[5];
    uint8_t travel, gap, nitro_slot, weapons;
} RnrSpin;

/* Stored in the checkpointed scene page. The race never mutates this. */
typedef struct {
    RnrSpin spin;
    uint32_t seed;
    uint16_t held;
    uint8_t used, nitro[4], next;
} RnrWheel;

const RnrSpin *rnr_prize_view(void);
int rnr_wheel_active(const uint8_t *ram);
void rnr_wheel_trade(uint8_t *ram, unsigned player);
unsigned rnr_wheel_nitro(const uint8_t *ram, unsigned player);
int rnr_wheel_valid(const RnrWheel *w, const uint8_t *r);
void rnr_wheel_finish(RnrWheel *w, unsigned humans, uint32_t random);
int rnr_wheel_open(RnrWheel *w, JSV10_2Machine *m, const RnrMods *mods,
                   const uint16_t *pads, int travel, unsigned next);
int rnr_wheel_tick(RnrWheel *w, uint8_t *r, RnrMods *mods, const uint16_t *pads, unsigned *sound);
#endif
