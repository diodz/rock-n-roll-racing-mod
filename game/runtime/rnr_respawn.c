#include "rnr_respawn.h"

uint8_t rnr_respawn_tick(uint8_t returning, uint8_t laps, uint8_t delay) {
    if (returning || !laps || !delay) return delay;
    return (uint8_t)(delay - 1);
}

uint8_t rnr_respawn_heading(uint8_t cell, uint8_t exit_cell) {
    /* The respawn table uses the opposite delta to the navigation table.
       Keep the wrap before halving even for a missing exit. */
    return (uint8_t)(exit_cell - cell + 8) / 2;
}

uint8_t rnr_respawn_height(uint8_t floor, int airborne) {
    return (uint8_t)(floor + (airborne ? RNR_RETURN_HEIGHT : 0));
}

RnrFall rnr_fall_step(uint8_t remaining, uint8_t vx, uint8_t vy) {
    if (!remaining) remaining = RNR_FALL_TICKS;
    /* Horizontal speed approaches rest without crossing zero. The other
       component keeps the wrapping acceleration used by the course. */
    int x = vx < 128 ? vx : vx - 256;
    x = x < -2 ? x + 2 : x > 2 ? x - 2 : 0;
    return (RnrFall){(uint8_t)(remaining-1),(uint8_t)x,(uint8_t)(vy+4)};
}

uint8_t rnr_debris_pattern(uint8_t model, uint8_t draw) {
    return (uint8_t)(4 * (draw & (model < 2 ? 3 : 7)));
}

uint16_t rnr_debris_velocity(uint8_t draw) {
    return (uint16_t)(((draw & 7) - 3) * 256);
}

uint16_t rnr_debris_lift(uint8_t draw) {
    return (uint16_t)(15 + (draw & 7));
}
