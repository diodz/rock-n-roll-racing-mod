#ifndef RNR_OPENING_H
#define RNR_OPENING_H
#include "v10_2_machine.h"

enum { OPEN_TITLE=1, OPEN_MAIN, OPEN_COUNT, OPEN_LEVEL };

/* The cursor, blink clock, remaining time and difficulty live in career
   RAM. Keep the input latch and pending transition in the scene trailer. */
typedef struct RnrOpening {
    uint16_t held;
    uint8_t page, delay, leaving, reserved[3];
} RnrOpening;

int rnr_native_opening(int enabled);
int rnr_opening_active(void);
const RnrOpening *rnr_opening(void);
void rnr_opening_restore(const RnrOpening *saved);
int rnr_opening_valid(const RnrOpening *v, const JSCPU *cpu, const uint8_t *ram);
void rnr_opening_latch(uint16_t held);
int rnr_opening_input(JSV10_2Machine *m, uint16_t *a, uint16_t *b);
void rnr_opening_step(JSV10_2Machine *m);

#endif
