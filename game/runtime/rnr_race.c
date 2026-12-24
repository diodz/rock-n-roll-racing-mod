#include "rnr_race.h"
#include "rnr_motion10.h"
#include "rnr_events10.h"
#include "rnr_hook.h"
#include "rnr_equipment.h"
#include "rnr_lap.h"
#include "rnr_standings.h"
#include "rnr_finish.h"
#include <string.h>

uint32_t rnr_race_random(RnrRace *r) {
    uint32_t x = r->random;
    x ^= x << 13;
    x ^= x >> 17;
    x ^= x << 5;
    return r->random = x;
}

static void refill(RnrRaceCar *c, const RnrGridCar *base) {
    for (unsigned s = 0; s < 3; ++s)
        c->charges[s] = rnr_equip_ammo(base->equipment[s],base->charges[s]);
}

int rnr_race_begin(RnrRace *r, const RnrGrid *g, unsigned humans) {
    if (!r || !g || humans > 4 || !g->laps || g->laps > 9 || g->item_count > RNR_GRID_ITEMS)
        return 0;
    unsigned n = 0;
    while (n < RNR_GRID_MARKERS && g->markers[n] < 64) ++n;
    if (!n || n >= RNR_GRID_MARKERS || g->markers[n] != RNR_LAP_END) return 0;
    memset(r,0,sizeof *r);
    r->random = g->seed ? g->seed : 1;
    r->humans = (uint8_t)humans;
    r->countdown = 48;
    for (unsigned i = 0; i < 4; ++i) {
        RnrRaceCar *c = r->cars + i;
        c->vehicle = g->cars[i].vehicle;
        c->hp = g->cars[i].hp;
        c->laps = g->laps;
        c->place = 8;
        c->reverse = (uint8_t)(n - 1);
        refill(c,&g->cars[i]);
    }
    rnr_motion_init(r,g);
    return 1;
}

static void place(RnrRace *r, unsigned i, int retired) {
    uint8_t places[4];
    for (unsigned j = 0; j < 4; ++j) places[j] = r->cars[j].place;
    for (unsigned j = 0; j < 4; ++j) {
        uint8_t p = (uint8_t)(retired ? 3-j : j);
        if (rnr_place_taken(p,places)) continue;
        r->cars[i].place = r->cars[i].rank = p;
        r->cars[i].laps = 0;
        rnr_hook_release(r,i);
        if (retired) r->retired |= 1u << i;
        else ++r->finished;
        break;
    }
}

static void progress(RnrRace *r, const RnrGrid *g, unsigned i, RnrTerrain from, RnrRaceEvents *ev) {
    RnrRaceCar *c = &r->cars[i];
    if (!c->laps || !c->hp || c->returning || c->fall || c->wreck) return;
    const uint8_t *m = g->markers;
    c->elapsed = rnr_lap_elapsed(c->elapsed);
    if (c->stalled < UINT16_MAX) ++c->stalled;
    if (c->wrong_way) --c->wrong_way;
    uint8_t cell = c->road.cell;
    if (c->road.row < 8 && c->road.col < 8 && cell != from.cell && c->cursor < RNR_LAP_READY) {
        unsigned k = c->cursor;
        if (c->jet && i < r->humans && m[k] != cell && m[k+1] != cell) {
            for (unsigned j = 2; j <= g->jet_skips && k+j < RNR_LAP_READY; ++j) {
                if (m[k+j] == RNR_LAP_END) break;
                if (m[k+j] == cell) { k += j; c->jet = 0; break; }
            }
        }
        RnrGate gate = rnr_lap_gate((uint8_t)k,cell,m[k],m[k+1]);
        if (gate.credit) {
            c->credit += gate.cursor - c->cursor;
            c->cursor = m[gate.cursor] == RNR_LAP_END ? RNR_LAP_READY : gate.cursor;
            c->reverse = rnr_lap_wrong_way(gate.cursor,m,RNR_GRID_MARKERS);
            c->wrong_way = c->elapsed = c->stalled = 0;
        } else if (cell == m[c->reverse]) {
            ev->reverse_gate |= 1u << i;
            c->wrong_way = 36;
            c->reverse = rnr_reverse_marker(c->reverse,m,RNR_GRID_MARKERS);
        }
    }
    if (!c->air) c->jet = 0;
    /* $80:91DA updates u/v before $80:B605 checks the previous tile.
       A jump can leave the road sideways on the very update it crosses
       the stripe. The following update no longer has the finish tile. */
    if (rnr_lap_line(c->cursor,from.tile,c->road.u,c->road.v) != RNR_LINE_CROSS) return;
    c->cursor = c->stalled = c->elapsed = c->wrong_way = c->jet = 0;
    c->reverse = rnr_lap_wrong_way(0,m,RNR_GRID_MARKERS);
    c->laps = rnr_lap_remaining(c->laps);
    ev->lap |= 1u << i;
    refill(c,&g->cars[i]);
    if (!c->laps) {
        place(r,i,0);
        ev->finish |= 1u << i;
    }
}

static void standings(RnrRace *r, const RnrGrid *g) {
    uint8_t gates[4], elapsed[4], laps[4];
    for (unsigned i = 0; i < 4; ++i) {
        gates[i] = r->cars[i].credit;
        elapsed[i] = r->cars[i].elapsed;
        laps[i] = r->cars[i].laps;
    }
    for (unsigned i = 0; i < 4; ++i) {
        RnrRaceCar *c = &r->cars[i];
        if (laps[i]) c->rank = rnr_live_rank(i,gates,elapsed);
        if (i >= r->humans || c->lap_bonus || (r->retired & (1u << i))) continue;
        for (unsigned j = 0; j < 4; ++j) {
            if (gates[i] >= gates[j]+16) {
                c->lap_bonus = 1;
                c->bonus += 5000;
                break;
            }
        }
    }
    if (r->phase == RACE_GREEN && rnr_finish_ready(r->humans ? r->humans : 4,laps,0)) {
        r->phase = RACE_FINISH;
        /* Measured from the last crossing. Allow about one second for
           braking before fading to the podium.
           An entirely retired field has no finish to play out. */
        unsigned human_mask = (1u << r->humans)-1;
        r->countdown = g->refined && (human_mask & ~r->retired) ? 35 : 15;
    }
}

static void podium(RnrRace *r) {
    uint8_t places[4], gates[4];
    for (unsigned i = 0; i < 4; ++i) {
        places[i] = r->cars[i].place;
        gates[i] = r->cars[i].credit;
    }
    for (uint8_t p = 0; p < 4; ++p) {
        if (rnr_place_taken(p,places)) continue;
        unsigned i = rnr_fill_car(places,gates);
        places[i] = r->cars[i].place = r->cars[i].rank = p;
    }
    r->phase = RACE_PODIUM;
}

/* Keep the last five updates for the normal fade. A human who crossed
   over the edge still gets to see the impact before the awards. */
static int finishing_jump(const RnrRace *r) {
    for (unsigned i = 0; i < r->humans; ++i) {
        const RnrRaceCar *c = &r->cars[i];
        if (r->retired & (1u << i)) continue;
        if (c->fall || c->wreck || (c->hp && c->air)) return 1;
    }
    return 0;
}

/* Latch short button taps on every display frame. Advance the world once
   per three frames, independently of rendering, audio and wall time. */
void rnr_race_tick(RnrRace *r, const RnrGrid *g, const uint16_t pads[4], RnrRaceEvents *ev) {
    memset(ev,0,sizeof *ev);
    if (r->phase == RACE_PODIUM) return;
    ++r->tick;
    uint16_t edges[4], input[4];
    for (unsigned i = 0; i < 4; ++i) {
        edges[i] = pads[i] & ~r->held[i];
        r->held[i] = pads[i];
        r->pressed[i] |= edges[i];
        input[i] = pads[i] | r->pressed[i];
    }
    if (r->paused) {
        unsigned i = r->paused - 1;
        if (edges[i] & (RACE_LEFT | RACE_RIGHT | RACE_UP | RACE_DOWN)) r->pause_choice ^= 1;
        if (edges[i] & (RACE_START | RACE_GAS | RACE_A)) {
            if (r->pause_choice && !(edges[i] & RACE_A)) {
                place(r,i,1);
                standings(r,g);
            }
            r->paused = r->pause_choice = 0;
        }
        memset(r->pressed,0,sizeof r->pressed);
        return;
    }
    if (r->phase == RACE_GREEN) {
        for (unsigned i = 0; i < r->humans; ++i) {
            if (r->cars[i].laps && (edges[i] & RACE_START)) {
                r->paused = (uint8_t)(i+1);
                return;
            }
        }
    }
    if (r->tick % 3) return;
    if (r->phase == RACE_GRID) {
        if (!--r->countdown) r->phase = RACE_GREEN;
    } else if (r->phase == RACE_FINISH && !g->refined && !finishing_jump(r)) {
        if (!--r->countdown) podium(r);
    } else {
        /* Assigned places are immutable. Keep the camera on the rolling
           car and let unfinished opponents race through the cooldown. */
        int closing = r->phase == RACE_FINISH;
        for (unsigned i = 0; i < 4; ++i)
            if (!r->cars[i].laps && (g->refined || r->cars[i].air)) rnr_motion_coast(r,g,i);
        RnrTerrain from[4];
        for (unsigned i = 0; i < 4; ++i) from[i] = r->cars[i].road;
        rnr_motion_tick(r,g,input,ev);
        rnr_events_tick(r,g,input,ev);
        for (unsigned i = 0; i < 4; ++i) {
            progress(r,g,i,from[i],ev);
            r->cars[i].last_pad = input[i];
        }
        standings(r,g);
        if (closing && (r->countdown != 6 || !finishing_jump(r))) {
            if (!--r->countdown) podium(r);
        }
    }
    memset(r->pressed,0,sizeof r->pressed);
}
