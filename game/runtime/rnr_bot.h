#ifndef RNR_BOT_H
#define RNR_BOT_H

#include <stdint.h>

enum { RNR_BOT_REVERSE_WAIT = 90, RNR_BOT_REVERSE_POWER = 30 };

typedef struct {
    uint8_t coast, power, throttle, brake;
} RnrBotPedals;

typedef struct {
    int8_t speed;
    uint8_t tile, u, v, current, next, alternate, error, distance;
    /* The route map supplies the exit match and turn for this cell and
       the possible next junction. The driver owns the choice to use it. */
    uint8_t junction, direct_left, next_tile, next_command, next_junction;
} RnrBotRoad;

typedef struct {
    uint8_t left, right, armed, anticipated;
} RnrBotTurn;

int rnr_bot_junction(uint8_t cell, uint8_t offset, uint8_t exit_cell);
uint8_t rnr_bot_next(const RnrBotRoad *road);
uint8_t rnr_bot_limit(const RnrBotRoad *road);
RnrBotPedals rnr_bot_pedals(int8_t speed, uint8_t limit, uint8_t coast, uint8_t power);
RnrBotTurn rnr_bot_turn(const RnrBotRoad *road, uint8_t armed);

#endif
