#ifndef RNR_LAP_H
#define RNR_LAP_H

#include <stdint.h>

enum { RNR_LAP_READY = 15, RNR_LAP_END = 255 };

typedef struct {
    uint8_t cursor, credit, sentinel;
} RnrGate;

/* The caller supplies the two candidates at the live cursor, after any
   checkpoint credit granted for a jump shortcut. */
RnrGate rnr_lap_gate(uint8_t cursor, uint8_t cell, uint8_t expected, uint8_t following);
uint8_t rnr_lap_elapsed(uint8_t elapsed);
uint8_t rnr_lap_wrong_way(uint8_t cursor, const uint8_t *markers, unsigned count);
uint8_t rnr_reverse_marker(uint8_t reverse, const uint8_t *markers, unsigned count);
int rnr_reverse_warning(uint8_t health, uint16_t timer);

typedef enum {
    RNR_LINE_WAIT, RNR_LINE_OTHER, RNR_LINE_EARLY, RNR_LINE_LATE, RNR_LINE_CROSS
} RnrLine;

RnrLine rnr_lap_line(uint8_t cursor, uint8_t tile, uint8_t u, uint8_t v);
uint8_t rnr_lap_remaining(uint8_t laps);

#endif
