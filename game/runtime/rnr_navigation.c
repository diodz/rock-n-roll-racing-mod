#include "rnr_navigation.h"

RnrHeadingMode rnr_heading_mode(uint8_t delay, uint8_t tile) {
    if (delay) return RNR_WAIT;
    return tile == RNR_CROSSING ? RNR_KEEP_HEADING : RNR_NEW_HEADING;
}

uint8_t rnr_heading_index(uint8_t cell, uint8_t next) {
    /* Off-route cells can have a missing exit. The byte wraps before
       division, so keep the full index for the logical library read. */
    return (uint8_t)(cell - next + 8) / 2;
}

RnrPath rnr_advance_path(uint8_t previous, uint8_t current, uint8_t cell,
                         uint8_t tile, uint8_t exit_cell) {
    if (current != cell) previous = current;
    /* The shared square has two possible routes. Continue straight along
       the approach axis, including on the second update in that square. */
    uint8_t next = tile == RNR_CROSSING ? (uint8_t)(2*cell - previous) : exit_cell;
    return (RnrPath){previous,cell,next};
}
