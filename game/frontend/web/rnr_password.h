#ifndef RNR_PASSWORD_H
#define RNR_PASSWORD_H
#include "v10_2_machine.h"

/* The two original password slots hold twelve symbols each. Display
   copies use two spaces between groups and a trailing zero. */
int rnr_password_encode(char out[15], const uint8_t *ram, unsigned slot);
void rnr_password_enter(uint8_t *ram);
int rnr_password_valid(const uint8_t *ram);
void rnr_password_latch(uint8_t *ram, const uint16_t held[4]);
/* Zero outside password entry, one plus the sound number during it,
   -1 to enter the garage or -2 to enter the Hall of Heroes. */
int rnr_password_input(JSV10_2Machine *m, uint16_t p1, uint16_t p2);
int rnr_password_art(uint32_t *rgba, const uint8_t *store, const uint8_t *ram);
#endif
