#include "rnr_object_life.h"

int rnr_object_full(uint16_t used, int cosmetic) {
    return cosmetic ? used >= RNR_EFFECT_LIMIT : used == RNR_OBJECT_SLOTS;
}

RnrObjectClock rnr_object_clock(uint16_t remaining) {
    return (RnrObjectClock){!remaining,remaining == RNR_OBJECT_OPEN,remaining == RNR_OBJECT_SPLIT};
}

uint16_t rnr_object_next_phase(uint16_t phase) {
    return (uint16_t)((phase + 2u) & 14u);
}

uint16_t rnr_object_smoke(unsigned stage) {
    return (uint16_t)(0x64 + 2*stage);
}

uint16_t rnr_object_flash(unsigned stage, int short_flash) {
    /* Brighten to the middle frame, then retrace the same frames. */
    unsigned peak = short_flash ? 1 : 2;
    if (stage > peak) stage = 2*peak - stage;
    return (uint16_t)(0xc0 + 4*stage);
}

uint16_t rnr_object_debris_index(uint16_t age) {
    return (uint16_t)((age & 12u) >> 1);
}

RnrObjectBadge rnr_object_badge(uint8_t health, uint8_t falling, uint8_t phase,
                               uint16_t timer, uint8_t previous, uint8_t rank, uint8_t tied) {
    int eligible = health && !falling;
    int refresh = !(phase & 127) || (!timer && previous != rank);
    int visible = eligible && (refresh || timer) && tied == 1;
    return (RnrObjectBadge){eligible,eligible && refresh,visible};
}
