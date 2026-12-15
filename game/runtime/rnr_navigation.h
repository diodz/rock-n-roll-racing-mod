#ifndef RNR_NAVIGATION_H
#define RNR_NAVIGATION_H

#include <stdint.h>

enum { RNR_CROSSING = 20, RNR_NO_ALTERNATE = 128 };

typedef struct {
    uint8_t previous, current, next;
} RnrPath;

/* The next turn is selected from the last observed tile. Crossings retain
   the approach heading until the car has exited. */
typedef enum { RNR_WAIT, RNR_KEEP_HEADING, RNR_NEW_HEADING } RnrHeadingMode;
RnrHeadingMode rnr_heading_mode(uint8_t delay, uint8_t tile);
uint8_t rnr_heading_index(uint8_t cell, uint8_t next);
RnrPath rnr_advance_path(uint8_t previous, uint8_t current, uint8_t cell,
                         uint8_t tile, uint8_t exit_cell);

#endif
