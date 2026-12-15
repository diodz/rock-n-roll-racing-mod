#ifndef RNR_GAMEPLAY_H
#define RNR_GAMEPLAY_H

#include "v10_2_machine.h"

enum { RNR_GAMEPLAY_HEROES = 55, RNR_GAMEPLAY_HEALTH = 148, RNR_GAMEPLAY_SIZE = 152 };

int rnr_gameplay_valid(const uint8_t *settings);
void rnr_gameplay_tables(uint8_t *image, const uint8_t *settings);
void rnr_gameplay_step(const uint8_t *settings, JSV10_2Machine *machine);

#endif
