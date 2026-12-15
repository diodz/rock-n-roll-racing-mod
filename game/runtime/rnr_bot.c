#include "rnr_bot.h"

int rnr_bot_junction(uint8_t cell, uint8_t offset, uint8_t exit_cell) {
    return (uint8_t)(cell + offset) == exit_cell;
}

uint8_t rnr_bot_next(const RnrBotRoad *r) {
    return r->next == 128 ? r->alternate : r->next;
}

static int bend(const RnrBotRoad *r) {
    return r->tile >= 8 && r->tile < 20;
}

uint8_t rnr_bot_limit(const RnrBotRoad *r) {
    if (bend(r) && (r->tile < 12 || r->next == 128 ||
                    (r->alternate != 128 && r->junction))) return 44;
    return 64;
}

RnrBotPedals rnr_bot_pedals(int8_t speed, uint8_t limit, uint8_t coast, uint8_t power) {
    RnrBotPedals out = {.coast = coast, .power = power};
    /* The first reverse tick arms and decrements the wait immediately.
       Its last tick already belongs to the powered recovery. */
    if (!coast && !power && speed < 0) out.coast = RNR_BOT_REVERSE_WAIT;
    if (out.coast) {
        if (--out.coast) {
            if (speed < 0) return out;
            out.coast = 0;
            out.throttle = speed < limit;
            out.brake = !out.throttle;
            return out;
        } else out.power = RNR_BOT_REVERSE_POWER;
    }
    if (out.power) {
        out.power = speed < 0 ? (uint8_t)(out.power - 1) : 0;
        out.throttle = 1;
    } else if (speed < limit) out.throttle = 1;
    else out.brake = 1;
    return out;
}

static RnrBotTurn steer(RnrBotTurn out, int left) {
    out.left = !!left;
    out.right = !left;
    return out;
}

static RnrBotTurn anticipate(const RnrBotRoad *r) {
    RnrBotTurn out = {.anticipated = 1};
    if (r->next_tile < 8 || r->next_tile >= 20 || r->next_command == 4) return out;
    if (r->next_command >= 2 && !r->next_junction) return out;
    return steer(out, r->next_command & 1);
}

RnrBotTurn rnr_bot_turn(const RnrBotRoad *r, uint8_t armed) {
    RnrBotTurn out = {.armed = armed};
    unsigned pair = r->error & 254u;
    if (r->error == 128 || pair == 2 || pair == 252) out.armed = 1;
    if (bend(r)) {
        if (r->tile < 12 || r->next == 128) {
            if (!r->error) return out.armed ? anticipate(r) : out;
            if (r->distance < 25) return out;
            if (r->error != 128) return steer(out, r->error < 128);
            /* At an ambiguous heading the tile orientation and parity of
               the cell step identify the outside of the bend. */
            unsigned orientation = r->tile < 12 ? r->tile >> 1 : (r->tile + 4) >> 2;
            unsigned odd = (r->current ^ rnr_bot_next(r)) & 1;
            int left = odd == (orientation & 1);
            return steer(out, left ^ (r->speed < 0));
        }
        if (r->alternate != 128) return r->junction ? steer(out, r->direct_left) : out;
    }

    /* Align with the lane after its midpoint. Earlier, look ahead at the
       next tile. Crossing the cell backwards reverses the travel axis. */
    uint8_t delta = (uint8_t)(r->current - r->next);
    uint8_t along = (delta & 1) ? r->u : r->v;
    uint8_t across = (delta & 1) ? r->v : r->u;
    if (delta >= 128) along = (uint8_t)(191 - along);
    if (along < 80) return anticipate(r);
    if (across >= 80 && across < 112) return out;
    int left = delta == 1 || delta == 248;
    return steer(out, left ^ (across < 80) ^ (r->speed < 0));
}
