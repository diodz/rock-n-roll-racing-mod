#ifndef RNR_SOUND_H
#define RNR_SOUND_H
#include "v10_2_machine.h"
int rnr_sound_install(const uint8_t *store, unsigned song, int boot);
int rnr_sound_intro(JSV10_2Machine *m, unsigned frame);
int rnr_sound_tick(JSV10_2Machine *m, uint8_t *phase, unsigned value, unsigned command);
#endif
