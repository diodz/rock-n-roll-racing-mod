#include "rnr_lap.h"

RnrGate rnr_lap_gate(uint8_t cursor, uint8_t cell, uint8_t expected, uint8_t following) {
    RnrGate gate = {.cursor = cursor};
    if (cursor == RNR_LAP_READY) return gate;
    /* The end marker takes precedence over matching the cell. A
       one-checkpoint shortcut is legal only before the end marker. */
    if (expected == RNR_LAP_END || (expected != cell && following == RNR_LAP_END)) {
        gate.cursor = RNR_LAP_READY;
        gate.sentinel = 1;
    } else {
        gate.credit = expected == cell ? 1 : following == cell ? 2 : 0;
        gate.cursor += gate.credit;
    }
    return gate;
}

uint8_t rnr_lap_elapsed(uint8_t elapsed) {
    return elapsed >= 128 ? elapsed : (uint8_t)(elapsed + 1);
}

uint8_t rnr_lap_wrong_way(uint8_t cursor, const uint8_t *markers, unsigned count) {
    if (cursor >= 2) return (uint8_t)(cursor - 2);
    /* The wrong-way detector wraps to the last marker when crossing
       the line or reaching the first checkpoint. Its scan stops on the
       high bit, unlike the forward scan's exact end marker. */
    unsigned i = 0;
    while (i < count && markers[i] < 128) ++i;
    return (uint8_t)(i - 1);
}

uint8_t rnr_reverse_marker(uint8_t reverse, const uint8_t *markers, unsigned count) {
    uint8_t prior = (uint8_t)(reverse-1);
    return prior < 128 ? prior : rnr_lap_wrong_way(0,markers,count);
}

int rnr_reverse_warning(uint8_t health, uint16_t timer) {
    return health && !timer;
}

RnrLine rnr_lap_line(uint8_t cursor, uint8_t tile, uint8_t u, uint8_t v) {
    if (cursor != RNR_LAP_READY) return RNR_LINE_WAIT;
    if (tile != 21 && tile != 22) return RNR_LINE_OTHER;
    int offset = tile == 21 ? u - 79 : v - 41;
    return offset < 0 ? RNR_LINE_EARLY : offset >= 56 ? RNR_LINE_LATE : RNR_LINE_CROSS;
}

uint8_t rnr_lap_remaining(uint8_t laps) {
    return laps ? (uint8_t)(laps - 1) : 0;
}
