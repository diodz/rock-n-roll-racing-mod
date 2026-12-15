#include "rnr_rival.h"

static uint8_t direction(uint8_t route) {
    return (uint8_t)(((route >> 1) + 4) & 8);
}

static uint8_t along(RnrRivalCar car, unsigned axis, unsigned reverse) {
    uint8_t pos = axis & 1 ? car.v : car.u;
    return reverse ? (uint8_t)(192 - pos) : pos;
}

int rnr_rival_aligned(uint8_t heading) {
    return heading < 32 && (heading & 7) == 4;
}

RnrRivalPlan rnr_rival_plan(RnrRivalCar actor, RnrRivalCar target) {
    RnrRivalPlan p = {0};
    p.axis = (uint8_t)(actor.next - actor.cell);
    p.delta = (uint8_t)(target.cell - actor.cell);
    p.actor_dir = direction(actor.route);
    p.target_dir = direction(target.route);
    /* Both positions are measured in the actor's direction of travel. */
    p.actor_along = along(actor, p.axis, p.actor_dir);
    p.target_along = along(target, p.axis, p.actor_dir);
    p.distance = (uint8_t)(p.target_along - p.actor_along);
    uint8_t step = (p.axis & 1) ? 1 : 8;
    if (!p.delta)
        p.side = (p.axis & 1) ? actor.u >= target.u : target.v >= actor.v;
    else
        p.side = p.delta != 1 && p.delta != 248;
    if (p.actor_dir) p.side ^= 1;

    /* An actor may keep driving after finishing. Only the target's
       remaining laps are tested. Differences wrap at byte boundaries. */
    if (!actor.hp) p.gate = RNR_RIVAL_ACTOR_DOWN;
    else if (!target.laps) p.gate = RNR_RIVAL_FINISHED;
    else if (!target.hp) p.gate = RNR_RIVAL_TARGET_DOWN;
    else if (actor.tile >= 21) p.gate = RNR_RIVAL_ACTOR_OFF;
    else if (target.tile >= 21) p.gate = RNR_RIVAL_TARGET_OFF;
    else if (target.tile >= 8 && target.tile < 20) p.gate = RNR_RIVAL_BEND;
    else if (p.delta && p.delta != step && p.delta != 256 - step) p.gate = RNR_RIVAL_LANE;
    else if (p.actor_dir != p.target_dir) p.gate = RNR_RIVAL_OPPOSITE;
    else if (p.side) {
        /* The close window includes -11 and +9. */
        p.gate = p.distance >= 245 || p.distance < 10 ? RNR_RIVAL_NEAR : RNR_RIVAL_FAR;
    } else if (!target.cooldown && rnr_rival_aligned(actor.heading)) p.gate = RNR_RIVAL_FORWARD;
    else p.gate = actor.mode ? RNR_RIVAL_FALLBACK : RNR_RIVAL_IDLE;
    return p;
}

int rnr_rival_roll(RnrRivalGate gate, uint8_t draw) {
    switch (gate) {
    case RNR_RIVAL_NEAR: case RNR_RIVAL_FORWARD: return !(draw & 15);
    case RNR_RIVAL_FALLBACK: return !(draw & 3);
    case RNR_RIVAL_BOOST: return (draw & 3) == 3;
    default: return 0;
    }
}

int rnr_boost_ready(uint8_t mode, uint8_t stock) {
    return !mode && stock;
}

uint8_t rnr_boost_cell(uint8_t current, uint8_t next) {
    return (uint8_t)(2 * next - current);
}

int rnr_boost_tile(uint8_t tile) {
    return tile < 8 || (tile >= 20 && tile != 23);
}
