#include "rnr_motion10.h"
#include "rnr_hook.h"
#include "rnr_events10.h"
#include "rnr_air.h"
#include "rnr_bot.h"
#include "rnr_navigation.h"
#include "rnr_opponent.h"
#include "rnr_pair.h"
#include "rnr_respawn.h"
#include "rnr_wall.h"
#include <stdlib.h>

/* Positions are 16.8 world coordinates. Negative values round down when
   taking a sample, just like the scrolling camera. */
static int16_t whole(int32_t x) {
    return (int16_t)(x / 256 - (x % 256 < 0));
}

static uint8_t cell_index(unsigned strip) {
    return strip >= 12 && strip < 36 ? (uint8_t)((strip - 12) / 3) : 9;
}

RnrTerrain rnr_motion_road(const RnrGrid *g, const RnrVehicle *v) {
    int16_t x = whole(v->x), y = whole(v->y);
    uint8_t row = cell_index(rnr_terrain_row_index(x,y));
    uint8_t col = cell_index(rnr_terrain_col_index(x,y));
    return rnr_terrain_sample(g->grid,row,col,g->selectors,x,y,v->vx,v->vy);
}

static int racing(const RnrRaceCar *c) {
    return c->hp && c->laps && !c->fall && !c->wreck && !c->returning;
}

static uint8_t facing(int step, uint8_t fallback) {
    switch (step) {
    case -1: return 12;
    case 1: return 28;
    case -8: return 4;
    case 8: return 20;
    default: return fallback;
    }
}

static void save_road(RnrRaceCar *c) {
    /* The tow sets the wheels down in the middle of the usable road,
       never on the same wall, hazard or precipice that caused a fall.
       Invert du = dx + 2dy and dv = 2dy - dx in fixed point. */
    int du = 96 - c->road.u, dv = 96 - c->road.v;
    c->safe_cell = c->road.cell;
    c->safe_x = c->vehicle.x + (du-dv)*128;
    c->safe_y = c->vehicle.y + (du+dv)*64;
    c->safe_heading = facing(c->next - c->road.cell,c->vehicle.heading);
}

/* A jump is a real gap along the route, not an absent exit at a crossing.
   Keep the run-up available to the tow truck, including on double jumps. */
static int ramp(const RnrGrid *g, unsigned cell) {
    if (cell >= 64) return 0;
    unsigned tile = g->grid[16*cell], next = g->exits[cell];
    return (tile == 4 || tile == 5) && next < 64 && g->grid[16*next] == RNR_FALL_TILE;
}

void rnr_motion_init(RnrRace *race, const RnrGrid *g) {
    for (unsigned i = 0; i < 4; ++i) {
        RnrRaceCar *c = &race->cars[i];
        c->road = rnr_motion_road(g,&c->vehicle);
        c->next = g->exits[c->road.cell];
        c->previous = (uint8_t)(2*c->road.cell - c->next);
        c->height = (uint16_t)(c->road.height * 256);
        save_road(c);
    }
}

static RnrDriveInput manual(unsigned pad) {
    if ((pad & (RACE_LEFT | RACE_RIGHT)) == (RACE_LEFT | RACE_RIGHT))
        pad &= ~(RACE_LEFT | RACE_RIGHT);
    if ((pad & (RACE_UP | RACE_DOWN)) == (RACE_UP | RACE_DOWN))
        pad &= ~(RACE_UP | RACE_DOWN);
    /* Headings count counterclockwise. A shoulder alone steers, adding
       the corresponding direction requests the sharper turning rate. */
    return (RnrDriveInput){
        .left = !!(pad & (RACE_RIGHT | RACE_R)),
        .right = !!(pad & (RACE_LEFT | RACE_L)),
        .sharp = ((pad & RACE_LEFT) && (pad & RACE_L)) ||
                 ((pad & RACE_RIGHT) && (pad & RACE_R)),
        .throttle = !!(pad & RACE_GAS),
        .brake = (pad & RACE_DOWN) && !(pad & (RACE_LEFT | RACE_RIGHT))
    };
}

static RnrOpponentCar observe(const RnrRaceCar *c) {
    const RnrVehicle *v = &c->vehicle;
    return (RnrOpponentCar){
        .cell = c->road.cell, .u = c->road.u, .v = c->road.v,
        .previous = c->previous, .next = c->next, .heading = v->heading,
        .speed = v->speed, .vx = v->vx, .vy = v->vy, .slip = v->slip,
        .hp = racing(c) ? c->hp : 0, .laps = c->laps, .checkpoint = c->cursor,
        .elapsed = c->elapsed, .air = c->air
    };
}

/* A player can leave oil on a takeoff lane. Look down a straight before
   committing to it, then finish steering before crossing the lip. */
static uint8_t avoid_drop(const RnrRace *r, const RnrGrid *g, RnrOpponentCar c, uint8_t aim) {
    int step = c.next - c.cell, horizontal = g->grid[16*c.cell] == 4;
    if ((!horizontal && g->grid[16*c.cell] != 5) || c.air || c.slip) return aim;
    int along = horizontal ? c.u : c.v, across = horizontal ? c.v : c.u;
    int sign = step > 0 ? 1 : -1;
    if (ramp(g,c.cell) && (sign > 0 ? along : 191-along) >= 96) return aim;
    int nearest = 288, lane = 0;
    for (unsigned j = 0; j < sizeof r->drops / sizeof r->drops[0]; ++j) {
        const RnrRaceDrop *d = &r->drops[j];
        if (!d->tile || d->cell >= 64 || (d->cell != c.cell && d->cell != c.next)) continue;
        if (g->grid[16*d->cell] != g->grid[16*c.cell]) continue;
        int distance = ((horizontal ? d->u : d->v) - along)*sign + (d->cell == c.next ? 192 : 0);
        if (distance < -8 || distance >= nearest) continue;
        nearest = distance;
        lane = (horizontal ? d->v : d->u) > 88 ? 56 : 124;
    }
    if (!lane) return aim;
    int slide = horizontal ? c.vy - c.vx : c.vy + c.vx;
    int error = lane - across - slide*3/4;
    int offset = error < -12 ? -2 : error > 12 ? 2 : 0;
    return (uint8_t)((facing(step,aim) + (horizontal ? -sign : sign)*offset) & 31);
}

static RnrDriveInput automatic(RnrOpponentInput *in, const RnrGrid *g, unsigned i,
                               RnrRace *r) {
    RnrRaceCar *driver = &r->cars[i];
    RnrOpponentCar c = in->cars[i];
    if (c.cell >= 64) return (RnrDriveInput){.automatic=1,.target_heading=c.heading};
    unsigned preset = g->cars[i].profile;
    in->seat = (uint8_t)i;
    in->preset = (uint8_t)(preset ? preset : 1 + g->difficulty%3);
    RnrOpponentOutput p = rnr_opponent_plan(in);
    RnrDriveInput input = {
        .automatic = 1, .target_heading = p.active ? p.heading : facing(c.next - c.cell,c.heading),
        .throttle = !p.active || p.throttle, .brake = p.brake
    };
    if (!preset) {
        RnrBotRoad road = {.tile=g->grid[16*c.cell], .current=c.cell, .next=c.next, .alternate=128};
        RnrBotPedals pedal = rnr_bot_pedals(c.speed,rnr_bot_limit(&road),driver->coast,driver->power);
        driver->coast = pedal.coast;
        driver->power = pedal.power;
        input.throttle = pedal.throttle;
        input.brake = pedal.brake;
        if (!p.avoiding && !p.corner && (road.tile < 8 || road.tile >= 21))
            input.target_heading = facing(c.next - c.cell,input.target_heading);
        /* The fixed 44-unit bend limit exceeds many cars' top speeds.
           Use the existing skill-aware approach and passing speeds while
           retaining the original pedals for recovery and straight runs. */
        if (g->refined && !c.air && !c.slip && c.speed > 0 && p.active && (p.corner || p.passing)) {
            input.throttle = p.throttle;
            input.brake = p.brake;
        }
    }
    int launching = ramp(g,c.cell);
    if (launching || ramp(g,c.next)) {
        input.throttle = 1;
        input.brake = 0;
        if (launching) input.target_heading = facing(c.next-c.cell,input.target_heading);
        input.target_heading = avoid_drop(r,g,c,input.target_heading);
    }
    /* A fast crest can put the driver in the air for another full cell.
       Finish lining up before the wheels leave the ground, even if the
       usual lane planner wants to dodge a patch further down the road. */
    if (g->refined && !c.air && (driver->road.tile == 4 || driver->road.tile == 5) &&
        driver->road.speed >= 8)
        input.target_heading = facing(c.next-c.cell,input.target_heading);
    return input;
}

/* Velocity is in eighths of a pixel per physics update. On slopes, the
   previous vertical velocity at the crest determines takeoff. */
static void elevation(RnrRaceCar *c, RnrTerrain road, unsigned shocks, uint8_t gravity) {
    uint8_t rise = (uint8_t)road.speed;
    if (!c->air && rnr_air_takeoff(rise,c->vz)) {
        c->air = 1;
        uint8_t z = rnr_air_launch_height(road.height,c->road.height);
        c->height = (uint16_t)(z * 256 + RNR_AIR_LAUNCH_FRACTION);
    }
    if (c->air) {
        c->height = rnr_air_integrate(c->height,c->vz);
        uint8_t velocity = rnr_air_gravity(c->vz,gravity);
        RnrLanding kind = rnr_vehicle_landing(c->height >> 8,road.height,rise,velocity,
                                               (uint8_t)shocks,road.tile);
        if (kind == RNR_AIR || road.tile == RNR_FALL_TILE) {
            c->vz = (uint8_t)rnr_air_clamp(velocity);
            return;
        }
        c->air = 0;
        if (kind == RNR_HARD) {
            /* The suspension absorbs the hit once. Reusing a positive
               rebound as slope velocity launches the car a second time
               on level ground and damps the landing twice. */
            rise = 0;
            c->vehicle.vx = rnr_vehicle_dampen(c->vehicle.vx);
            c->vehicle.vy = rnr_vehicle_dampen(c->vehicle.vy);
        }
    }
    c->height = (uint16_t)(road.height * 256);
    c->vz = (uint8_t)rnr_air_clamp(rise);
}

static unsigned wall_at(const RnrGrid *g, RnrTerrain t, uint8_t height) {
    unsigned j = t.tile-4;
    uint8_t x = g->swap[j] ? t.v : t.u, y = g->swap[j] ? t.u : t.v;
    if (g->mirror_x[j]) x = (uint8_t)(191-x);
    if (g->mirror_y[j]) y = (uint8_t)(191-y);
    return rnr_wall_contact(t.tile,t.u,t.v,x,y,height,t.height);
}

int rnr_motion_clear(const RnrGrid *g, RnrTerrain road) {
    return road.tile != RNR_FALL_TILE && wall_at(g,road,road.height) == RNR_WALL_CLEAR;
}

static unsigned contact(const RnrGrid *g, const RnrRaceCar *c) {
    if (c->road.tile == RNR_FALL_TILE)
        return c->air && c->height < 32768 ? RNR_WALL_CLEAR : RNR_WALL_FALL;
    return wall_at(g,c->road,c->height >> 8);
}

static void rebound(const RnrGrid *g, RnrVehicle *v, unsigned n) {
    unsigned sector = rnr_wall_sector(v->vx,v->vy);
    unsigned dir = g->direction[n][sector] & 15;
    unsigned loss = g->attenuation[n][sector];
    uint8_t speed = rnr_wall_speed(v->speed < 0 ? -v->speed : v->speed,
                                   g->factors[loss < 5 ? loss : 4]);
    v->heading = g->reflect[n/2][v->heading & 31] & 31;
    v->vx = rnr_wall_component(speed,g->rebound_x[dir]);
    v->vy = rnr_wall_component(speed,g->rebound_y[dir]);
}

/* Down + gas + steering gives up some lateral grip. Charge only a
   continuous, high-speed turn, then release Down while still on gas.
   The boost is separate from Nitro so it never consumes or blocks it. */
static void wheel_input(RnrRaceCar *c, unsigned pad, RnrDriveInput *input,
                        RnrRaceEvents *events, unsigned i) {
    RnrVehicle *v = &c->vehicle;
    int turn = input->right - input->left;
    if (c->air && v->jet_flight) {
        if (turn && !(v->jet_flight % 4)) rnr_vehicle_air_turn(v,turn > 0);
        ++v->jet_flight;
    }
    int braking = (pad & RACE_DOWN) && !(pad & RACE_UP);
    int charge = abs(v->slide);
    if (!c->air && !v->slip && !c->boost && !v->burst && !c->cooldown &&
        !c->terrain_time && input->throttle && v->speed >= (charge ? 12 : 24)) {
        if (braking && turn) {
            if (turn*v->slide < 0) charge = 0;
            v->slide = (int8_t)(turn * (charge < 8 ? charge+1 : 8));
            input->brake = 0;
            if (!charge) events->skid |= 1u << i;
            return;
        }
        if (!braking && charge >= 3) {
            v->burst = charge >= 6 ? 9 : 5;
            events->boost |= 1u << i;
        }
    }
    v->slide = 0;
}

static unsigned drive(RnrRaceCar *c, const RnrGrid *g, unsigned i, RnrDriveInput input,
                      RnrRaceEvents *events) {
    RnrVehicle *v = &c->vehicle;
    rnr_vehicle_steer(v,input,c->air);
    RnrHandling h = g->cars[i].handling;
    h.limit = rnr_vehicle_limit(h.base_speed,g->speed_adjust[c->rank & 3],
                                input.automatic ? 0 : g->speed_percent);
    h.boost = c->boost;
    if (!input.automatic && rnr_wheeled(g,i)) {
        if (v->slide && h.damping > 1) --h.damping;
        if (v->burst) {
            if (!c->boost && !v->slip && !input.brake) {
                /* A short, tapering kick at the selected race speed. */
                h.base_speed = h.limit;
                h.boost = v->burst > 3 ? 3 : v->burst;
                --v->burst;
            } else v->burst = 0;
        }
    }
    h.airborne = c->air;
    /* Jet shortcut credit can expire in flight. Player thrust is
       independent of that credit. Bots keep their planned arcs. */
    h.air_thrust = !input.automatic;
    h.incline = c->road.slope;
    int powered = input.throttle && !input.brake;
    int jumping = powered && !v->slip && ramp(g,c->road.cell);
    if (h.incline && powered && (v->speed < 12 || (jumping && v->speed < 36))) {
        /* Use the gentler grade impulse when starting on a steep hill
           or building up speed for a jump with the lower engine tiers. */
        h.incline = h.incline < 0 ? -1 : 1;
        h.road_level = 3;
    }
    if (c->road.tile == 4 || c->road.tile == 5) {
        unsigned t = c->road.tile-4, dir = (v->heading & 31) / 2;
        h.slope_x = g->slope_x[t][dir];
        h.slope_y = g->slope_y[t][dir];
    }
    if (rnr_vehicle_drive(v,input,h) && !input.automatic && g->cars[i].model >= 2)
        events->skid |= 1u << i;
    return jumping ? (h.limit < 30 ? 32 : 28) : 0;
}

static void move(RnrRaceCar *c, const RnrGrid *g, unsigned i, unsigned launch,
                 RnrRaceEvents *events) {
    RnrVehicle *v = &c->vehicle;
    rnr_vehicle_integrate(v);
    RnrTerrain t = rnr_motion_road(g,v);
    /* A powered launch at two or more pixels of rise per update receives
       3.5 pixels of lift, or 4 at the reduced speed setting. This gives
       the base car a chance at a second jump after a hard landing. The
       player can still miss by braking or leaving the ramp askew. */
    if (launch && t.tile == RNR_FALL_TILE && !c->air && c->vz >= 16 && c->vz < launch)
        c->vz = (uint8_t)launch;
    int jet = c->air && v->jet_flight && rnr_wheeled(g,i);
    int vx = v->vx, vy = v->vy;
    elevation(c,t,g->cars[i].shocks,g->gravity);
    RnrPath path = rnr_advance_path(c->previous,c->road.cell,t.cell,t.tile,g->exits[t.cell]);
    c->previous = path.previous;
    c->next = path.next;
    c->road = t;
    unsigned wall = contact(g,c);
    if (jet && !c->air) {
        v->jet_flight = 0;
        if (wall == RNR_WALL_CLEAR && !v->slip && !c->cooldown && v->speed >= 12) {
            /* Restore pre-impact momentum, including a tow. Evaluate the
               bonus after car collisions, damage and surface hazards. */
            v->vx = (int8_t)vx;
            v->vy = (int8_t)vy;
            events->land |= 1u << i;
        }
    }
    if (wall == RNR_WALL_FALL) {
        c->fall = RNR_FALL_TICKS;
    } else if (wall < RNR_WALL_CLEAR) {
        rebound(g,v,wall);
        events->crash |= 1u << i;
    } else if (!c->air && !ramp(g,t.cell) && !g->grid[16*t.cell+13] &&
               !g->grid[16*t.cell+14] && (t.tile < 12 || t.tile > 20)) {
        /* Avoid marked hazards and junctions with ambiguous exits. */
        save_road(c);
    }
}

void rnr_motion_jet(RnrRaceCar *c) {
    c->jet = c->air = 1;
    c->vz = 32;
    c->height = (uint16_t)((c->road.height+13)*256+127);
}

/* Steering is locked in flight. Commit only to a jump down a straight,
   with time to settle the suspension and steer before the next turn.
   Run the actual physics on a copy so gravity, drift and the individual
   car's landing response match the eventual race without touching RNG. */
int rnr_motion_jump_clear(const RnrRace *r, const RnrGrid *g, unsigned i, int evade) {
    if (i >= 4) return 0;
    const RnrRaceCar *c = &r->cars[i];
    const RnrVehicle *v = &c->vehicle;
    if (!racing(c) || c->jet || c->air || c->boost || c->cooldown ||
        c->wrong_way || c->terrain_time || v->slip || v->speed < 18) return 0;
    int step = c->next - c->road.cell, sign = step > 0 ? 1 : -1;
    int horizontal = step == sign;
    if ((!horizontal && step != sign*8) || (v->heading & 30) != facing(step,0) ||
        c->road.tile != (horizontal ? 4 : 5) || c->road.slope || ramp(g,c->road.cell)) return 0;
    int speed = (horizontal ? v->vx + v->vy : v->vy - v->vx)*sign;
    int drift = horizontal ? v->vy - v->vx : v->vx + v->vy;
    if (drift < -4 || drift > 4 || speed < 24) return 0;
    /* Forward speeds are in quarters of a road pixel per tick. Allow
       enough time to clear a slower car by one length before touchdown. */
    unsigned needed = evade ? 0 : 65;
    for (unsigned j = 0; j < 4; ++j) {
        const RnrRaceCar *other = &r->cars[j];
        if (i == j || !racing(other) || other->air ||
            (other->road.cell != c->road.cell && other->road.cell != c->next) ||
            other->next - other->road.cell != step) continue;
        int du = other->road.u - c->road.u, dv = other->road.v - c->road.v;
        int gap = (horizontal ? du : dv)*sign + (other->road.cell == c->next ? 192 : 0);
        int lateral = horizontal ? dv : du;
        const RnrVehicle *lead = &other->vehicle;
        int ahead = (horizontal ? lead->vx + lead->vy : lead->vy - lead->vx)*sign;
        if (gap < 24 || gap > 150 || lateral < -36 || lateral > 36 ||
            ahead < 0 || speed < ahead + 8) continue;
        unsigned ticks = (unsigned)((4*(gap+28) + speed-ahead-1)/(speed-ahead));
        if (ticks < needed) needed = ticks;
    }
    if (needed > 64) return 0;
    RnrRaceCar trial = *c;
    RnrRaceEvents events = {0};
    RnrDriveInput input = {.automatic=1,.target_heading=v->heading,.throttle=1};
    rnr_motion_jet(&trial);
    unsigned landed = 0;
    for (unsigned t = 1; t <= 64; ++t) {
        unsigned launch = drive(&trial,g,i,input,&events);
        move(&trial,g,i,launch,&events);
        RnrTerrain road = trial.road;
        int lane = horizontal ? road.v : road.u;
        if (events.crash || (road.tile != c->road.tile && road.tile != c->road.tile+17) ||
            trial.next-road.cell != step || lane < 36 || lane > 142 || ramp(g,road.cell)) return 0;
        if ((!trial.air || landed) && (road.slope || g->grid[16*road.cell+14])) return 0;
        if (!trial.air && !landed) {
            if (t < needed) return 0;
            landed = t;
        }
        if (landed && t >= landed+4) return 1;
    }
    return 0;
}

void rnr_motion_coast(RnrRace *r, const RnrGrid *g, unsigned i) {
    if (i >= 4 || (r->retired & (1u << i))) return;
    RnrRaceCar *c = &r->cars[i];
    if (c->laps || c->place >= 4 || !c->hp || c->fall || c->wreck || c->returning) return;
    RnrVehicle *v = &c->vehicle;
    if (!c->air && !v->speed && !v->vx && !v->vy) return;
    c->boost = c->jet = 0;
    /* Preserve the velocity across the line, then shed two speed units
       per grounded tick. A moving car rolls about half a road cell. */
    RnrRaceCar next = *c;
    rnr_vehicle_integrate(&next.vehicle);
    RnrTerrain road = rnr_motion_road(g,&next.vehicle);
    elevation(&next,road,g->cars[i].shocks,g->gravity);
    next.road = road;
    /* Keep a finisher's jump in flight across a gap. Only a missed
       landing starts the fall. A grounded car still brakes at the lip. */
    unsigned wall = contact(g,&next);
    if (c->air && wall == RNR_WALL_FALL) {
        next.fall = RNR_FALL_TICKS;
        *c = next;
        return;
    }
    if (wall != RNR_WALL_CLEAR) {
        v->speed = v->vx = v->vy = 0;
        c->vz = c->air = 0;
        c->height = (uint16_t)(c->road.height*256);
        return;
    }
    RnrPath path = rnr_advance_path(c->previous,c->road.cell,road.cell,road.tile,g->exits[road.cell]);
    next.previous = path.previous;
    next.next = path.next;
    *c = next;
    if (!c->air) {
        int speed = v->speed < 0 ? -v->speed : v->speed;
        if (speed <= 2) v->speed = v->vx = v->vy = 0;
        else {
            v->speed += v->speed < 0 ? 2 : -2;
            v->vx -= (int8_t)((2*v->vx + (v->vx < 0 ? -speed/2 : speed/2))/speed);
            v->vy -= (int8_t)((2*v->vy + (v->vy < 0 ? -speed/2 : speed/2))/speed);
        }
    }
}

static RnrPairCar pair_car(const RnrRaceCar *c, unsigned mass) {
    const RnrVehicle *v = &c->vehicle;
    return (RnrPairCar){
        .x = whole(v->x), .y = whole(v->y), .z = c->height >> 8,
        .cooldown = c->cooldown, .hp = racing(c) ? c->hp : 0, .laps = c->laps,
        .speed = (uint8_t)v->speed, .mass = (uint8_t)mass, .heading = v->heading,
        .vx = v->vx, .vy = v->vy, .slip = v->slip
    };
}

static void collide(RnrRace *r, const RnrGrid *g, RnrRaceEvents *events) {
    RnrPairCar cars[4];
    for (unsigned i = 0; i < 4; ++i) cars[i] = pair_car(&r->cars[i],g->cars[i].mass);
    for (unsigned i = 0; i < 4; ++i) {
        for (unsigned j = i+1; j < 4; ++j) {
            if (rnr_pair_gate(cars[i],cars[j]) != RNR_PAIR_CONTACT) continue;
            unsigned shooter = rnr_hook_contact(r,i,j);
            if (shooter < RNR_GRID_SEATS) {
                /* Reverse speed is a high unsigned byte in the original
                   priority check. For a winched pair compare actual motion
                   after tension, so dragging a car backwards cannot shield it. */
                cars[i].speed = (uint8_t)(abs(cars[i].vx) + abs(cars[i].vy));
                cars[j].speed = (uint8_t)(abs(cars[j].vx) + abs(cars[j].vy));
            }
            rnr_pair_resolve(&cars[i],&cars[j]);
            events->crash |= (1u << i) | (1u << j);
            if (shooter < RNR_GRID_SEATS) {
                unsigned victim = shooter == i ? j : i;
                /* The impact still scores and damages normally. Soak up
                   half the pull on contact instead of swapping velocities
                   and flinging the shooter back down the straight. */
                if (!g->legacy_grapple) {
                    cars[i].vx = r->cars[i].vehicle.vx/2;
                    cars[i].vy = r->cars[i].vehicle.vy/2;
                    cars[j].vx = r->cars[j].vehicle.vx/2;
                    cars[j].vy = r->cars[j].vehicle.vy/2;
                }
                if (!cars[victim].hp && !r->cars[victim].invincible)
                    rnr_attack_credit(r,events,shooter,victim);
            }
        }
    }
    for (unsigned i = 0; i < 4; ++i) {
        RnrRaceCar *c = &r->cars[i];
        RnrPairCar a = cars[i];
        if (a.cooldown == c->cooldown) continue;
        c->cooldown = a.cooldown;
        c->vehicle.heading = a.heading;
        c->vehicle.vx = a.vx;
        c->vehicle.vy = a.vy;
        c->vehicle.slip = a.slip;
        if (!c->invincible && c->hp != a.hp) {
            c->hp = a.hp;
            events->hit |= 1u << i;
        }
    }
}

void rnr_motion_tick(RnrRace *r, const RnrGrid *g, const uint16_t pads[4], RnrRaceEvents *events) {
    /* Observe all cars first so a driver sees the same road and traffic
       regardless of the order in which the seats subsequently advance. */
    RnrOpponentInput in = {.tiles=g->grid, .exits=g->exits, .markers=g->markers};
    unsigned launch[4] = {0};
    for (unsigned i = 0; i < 4; ++i) in.cars[i] = observe(&r->cars[i]);
    for (unsigned i = 0; i < 4; ++i) {
        RnrRaceCar *c = &r->cars[i];
        if (c->cooldown) --c->cooldown;
        if (!racing(c)) continue;
        RnrDriveInput input = i < r->humans ? manual(pads[i]) : automatic(&in,g,i,r);
        if (i < r->humans && rnr_wheeled(g,i))
            wheel_input(c,pads[i],&input,events,i);
        else if (g->wheel_skills && i >= r->humans) {
            /* A departing player can hand control to a bot mid-turn. */
            c->vehicle.slide = 0;
            c->vehicle.burst = c->vehicle.jet_flight = 0;
        }
        launch[i] = drive(c,g,i,input,events);
    }
    /* Apply both ends after engine grip, before either car changes position. */
    rnr_hook_pull(r,g,events);
    for (unsigned i = 0; i < 4; ++i)
        if (racing(&r->cars[i])) move(&r->cars[i],g,i,launch[i],events);
    collide(r,g,events);
    for (unsigned i=0; i<r->humans; ++i) {
        RnrRaceCar *c = &r->cars[i];
        if ((events->crash & (1u<<i)) || c->fall || !c->hp) {
            c->vehicle.slide = 0;
            c->vehicle.jet_flight = c->vehicle.burst = 0;
        }
    }
}
