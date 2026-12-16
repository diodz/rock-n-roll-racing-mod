/* The machine supplies one sample immediately before the seat's pedals
   and steering are read. The planner has no hidden history to rewind. */
#include "rnr_physics_check.h"
#include "rnr_opponent.h"
#include "rnr_roster.h"

#ifdef RNR_PHYSICS_CHECK
#include <emscripten/emscripten.h>
static uint32_t decisions[4][5];
EMSCRIPTEN_KEEPALIVE const uint32_t *rnr_physics_opponents(void) { return decisions[0]; }
void rnr_opponent_reset(void) {
    for (unsigned i = 0; i < 4; ++i)
        for (unsigned j = 0; j < 5; ++j) decisions[i][j] = 0;
}
#endif

void rnr_opponent_drive(JSV10_2Machine *m, unsigned i, unsigned preset) {
    uint8_t *r = m->wram;
    if (!rnr_roster_career(r) || !r[0xbeb] || r[0xbef] || r[0xa1a+i] || r[0xc82+i]) return;
    RnrOpponentInput input = {
        .seat = i, .preset = preset, .tiles = r+0x1b00,
        .exits = r+0xa99, .markers = r+0xdb5
    };
    for (unsigned j = 0; j < 4; ++j) {
        input.cars[j] = (RnrOpponentCar){
            .cell = r[0xc31+j], .u = r[0xcdd+j], .v = r[0xce1+j],
            .previous = r[0xcb5+j], .next = r[0xca7+j], .heading = r[0xc7a+j],
            .speed = (int8_t)r[0x48+j], .vx = (int8_t)r[0x80+j], .vy = (int8_t)r[0x84+j],
            .hp = r[0xc82+j] || r[0xa1a+j] ? 0 : r[0xedf+j], .laps = r[0xef1+j], .checkpoint = r[0xc39+j],
            .elapsed = r[0xc45+j], .air = r[0xc7e + j], .slip = r[0xcbd+j]
        };
    }
    RnrOpponentOutput p = rnr_opponent_plan(&input);
    if (!p.active) return;
    r[0xa4f+i] = p.heading;
    r[0xa6e + i] = p.throttle;
    r[0xa6a+i] = p.brake;
    r[0xa62+i] = p.left;
    r[0xa66+i] = p.right;
#ifdef RNR_PHYSICS_CHECK
    ++decisions[i][0];
    decisions[i][1] += p.passing;
    decisions[i][2] += p.avoiding;
    decisions[i][3] += p.brake != 0;
    decisions[i][4] += p.corner != 0;
#endif
}
