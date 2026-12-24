#include "rnr_hook.h"
#include "rnr_motion10.h"
#include "rnr_object_hit.h"
#include "rnr_respawn.h"
#include <stdlib.h>
#include <string.h>

/* Distances use the driving plane, before the camera halves the Y axis.
   Four short collision samples per step keep a fast hook from skipping cars. */
enum { REACH = 352, FLIGHT = 22, REEL = 48, STEP = 7, RADIUS = 15 };

static int driving(const RnrRaceCar *c) {
    return c->hp && c->laps && !c->wreck && !c->fall && !c->returning;
}

static int grounded(const RnrRaceCar *c) {
    return driving(c) && !c->air;
}

int rnr_hook_ready(const RnrRace *r, unsigned seat) {
    if (!grounded(&r->cars[seat])) return 0;
    for (unsigned i = 0; i < RNR_OBJECT_SLOTS; ++i) {
        const RnrRaceObject *o = &r->objects[i];
        if (o->kind == RNR_HOOK && (o->owner == seat || o->target == seat)) return 0;
    }
    return 1;
}

static int eligible(const RnrRace *r, unsigned seat, unsigned owner) {
    return seat != owner && !r->cars[seat].invincible && rnr_hook_ready(r,seat);
}

/* Use the car's actual drive direction, including the duplicated headings.
   Sweep in 16.8 fixed point. The endpoint is the center of the hook sprite. */
void rnr_hook_launch(RnrRaceObject *o, const RnrRaceCar *c, unsigned seat) {
    unsigned dir = c->vehicle.heading >> 1;
    int dx = rnr_vehicle_sine(dir+4), dy = -rnr_vehicle_sine(dir);
    o->kind = RNR_HOOK;
    o->owner = (uint8_t)seat;
    o->target = RNR_HIT_NO_TARGET;
    o->tile = RNR_HOOK_TILE;
    o->life = FLIGHT;
    o->vx = (int16_t)(dx*STEP*4);
    o->vy = (int16_t)(dy*STEP*2);
    o->x = c->vehicle.x + 8*256 + dx*12;
    o->y = c->vehicle.y + 12*256 + dy*6;
    o->z = (int16_t)((c->height >> 8)+1);
}

static int within(int x, int y, int limit) {
    return abs(x) <= limit && abs(y) <= limit && x*x + y*y <= limit*limit;
}

/* The head and cable can span the inside of an elbow, including the
   empty square between its two legs. Don't open up the outside wall
   or an unrelated gap. The bend transforms put its pivot at (0,0). */
static int inside_bend(const RnrGrid *g, RnrTerrain t) {
    if (t.row >= 8 || t.col >= 8) return 0;
    for (int j = -1; j <= 1; ++j) {
        int row = t.row+j;
        if (row < 0 || row >= 8) continue;
        for (int i = -1; i <= 1; ++i) {
            int col = t.col+i;
            if (col < 0 || col >= 8) continue;
            int tile = g->grid[16*(row*8+col)];
            if (tile < 8 || tile > 11) continue;
            int x = t.u - 192*i, y = t.v - 192*j;
            if (g->mirror_x[tile-4]) x = 191-x;
            if (g->mirror_y[tile-4]) y = 191-y;
            if (x >= 40 || y >= 40 || x+y < -192) continue;
            if (t.tile == RNR_FALL_TILE && (x >= 0 || y >= 0)) continue;
            int bend = row*8+col;
            int u = bend + (g->mirror_x[tile-4] ? 1 : -1);
            int v = bend + (g->mirror_y[tile-4] ? 8 : -8);
            if (u < 0 || u/8 != row || v < 0 || v >= 64) continue;
            if ((g->exits[u] == bend && g->exits[bend] == v) ||
                (g->exits[v] == bend && g->exits[bend] == u)) return 1;
        }
    }
    return 0;
}

static int open_line(const RnrGrid *g, RnrTerrain t) {
    return rnr_motion_clear(g,t) || inside_bend(g,t);
}

static int clear_path(const RnrGrid *g, const RnrVehicle *v, int32_t x, int32_t y, int latched) {
    int dx = x-v->x, dy = y-v->y;
    int steps = (abs(dx) + 2*abs(dy))/(8*256) + 1;
    for (int n = 1; n < steps; ++n) {
        RnrVehicle p = {.x=v->x+dx*n/steps, .y=v->y+dy*n/steps};
        RnrTerrain t = rnr_motion_road(g,&p);
        if (latched && t.tile != RNR_FALL_TILE) continue;
        if (!open_line(g,t)) return 0;
    }
    return 1;
}

int rnr_hook_aim(const RnrRace *r, const RnrGrid *g, unsigned seat) {
    if (!rnr_hook_ready(r,seat)) return 0;
    const RnrVehicle *v = &r->cars[seat].vehicle;
    unsigned dir = v->heading >> 1;
    int ux = rnr_vehicle_sine(dir+4), uy = -rnr_vehicle_sine(dir);
    for (unsigned i = 0; i < 4; ++i) {
        if (!eligible(r,i,seat)) continue;
        const RnrVehicle *t = &r->cars[i].vehicle;
        int x = (t->x-v->x)/256, y = (t->y-v->y)/128;
        if (within(x,y,REACH-32) && x*ux+y*uy >= 48*256 &&
            abs(x*uy-y*ux) <= 12*256 && clear_path(g,v,t->x,t->y,0)) return 1;
    }
    return 0;
}

static void attach(RnrRaceObject *o, const RnrRaceCar *c) {
    o->x = c->vehicle.x + 8*256;
    o->y = c->vehicle.y + 12*256;
    o->z = (int16_t)((c->height >> 8)+1);
}

static unsigned catch_car(const RnrRace *r, const RnrRaceObject *o) {
    unsigned best = RNR_HIT_NO_TARGET;
    int nearest = REACH*REACH+1;
    const RnrVehicle *v = &r->cars[o->owner].vehicle;
    for (unsigned i = 0; i < 4; ++i) {
        const RnrRaceCar *c = &r->cars[i];
        const RnrVehicle *t = &c->vehicle;
        if (!within((t->x+8*256-o->x)/256,(t->y+12*256-o->y)/128,RADIUS) ||
            abs((c->height >> 8)+1-o->z) >= 8 || !eligible(r,i,o->owner)) continue;
        int x = (t->x-v->x)/256, y = (t->y-v->y)/128;
        if (!within(x,y,REACH) || x*o->vx + 2*y*o->vy <= 0) continue;
        int distance = x*x+y*y;
        if (distance < nearest) {
            nearest = distance;
            best = i;
        }
    }
    return best;
}

static void sparks(RnrRaceObject *o) {
    o->kind = RNR_SPARK;
    o->tile = RNR_SPARK_TILE;
    o->life = 4;
    o->phase = 0;
    o->vx = o->vy = o->vz = 0;
}

static int jetting(const RnrRaceObject *o) {
    return o->target < 4 && (o->jet_dx || o->jet_dy);
}

static int length(int dx, int dy) {
    int x = abs(dx), y = abs(dy);
    int distance = x > y ? x+3*y/8 : y+3*x/8;
    return distance ? distance : 1;
}

static int linked(const RnrGrid *g, const RnrRaceObject *o, const RnrRaceCar *a, const RnrRaceCar *b) {
    if (!driving(a) || !driving(b) || b->invincible) return 0;
    /* Only a deliberate jet by the target unhooks it (rnr_hook_jet).
       Both ends can leave the ground over a crest or after a hit. */
    return !g->legacy_grapple || (!b->air && (!a->air || jetting(o)));
}

/* Ground contact has already been resolved when the cars overlap. If
   they cleared each other vertically, let go without touching velocity.
   The launch vector also catches a glancing pass across a bend. */
static int passed(const RnrRaceObject *o, const RnrRaceCar *a, const RnrRaceCar *b) {
    int dx = (b->vehicle.x-a->vehicle.x)/256, dy = (b->vehicle.y-a->vehicle.y)/128;
    if (jetting(o) && dx*o->jet_dx + dy*o->jet_dy <= 0) return 1;
    return (a->cooldown || b->cooldown || abs((a->height>>8)-(b->height>>8)) >= 4) &&
           within(dx,dy,14);
}

/* Only strain a scraping cable if it is actually stuck. Relative
   speed along the cable is in quarter pixels per physics step. */
static int pinned(const RnrVehicle *a, const RnrVehicle *b) {
    int dx = (b->x-a->x)/256, dy = (b->y-a->y)/128;
    return (a->vx-b->vx)*dx + (a->vy-b->vy)*dy < 8*length(dx,dy);
}

void rnr_hook_tick(RnrRace *r, const RnrGrid *g, RnrRaceObject *o, RnrRaceEvents *e) {
    if (o->owner >= 4) goto release;
    const RnrRaceCar *owner = &r->cars[o->owner];
    const RnrVehicle *v = &owner->vehicle;
    if (!driving(owner) || !o->life) goto release;
    --o->life;
    if (o->target < 4) {
        const RnrRaceCar *c = &r->cars[o->target];
        if (!linked(g,o,owner,c)) goto release;
        if (!g->legacy_grapple && passed(o,owner,c)) goto release;
        if (!owner->air) o->jet_dx = o->jet_dy = 0;
        attach(o,c);
        if (o->scraping && !jetting(o) && (g->legacy_grapple || pinned(v,&c->vehicle))) ++o->phase;
        else o->phase = o->phase > 2 ? (uint8_t)(o->phase-2) : 0;
        if (o->phase >= RNR_HOOK_BREAK || !o->life) {
            e->snap |= 1u << o->owner;
            o->x = (o->x+v->x+8*256)/2;
            o->y = (o->y+v->y+12*256)/2;
            sparks(o);
            return;
        }
        /* Reach and line of sight constrain the shot, not a hooked
           pair stretching the cable while the winch takes up slack. */
        if (!g->legacy_grapple) return;
    } else {
        if (g->legacy_grapple && owner->air) goto release;
        for (unsigned sample = 0; sample < 4; ++sample) {
            o->x += o->vx/4;
            o->y += o->vy/4;
            RnrVehicle p = {.x=o->x-8*256,.y=o->y-12*256};
            RnrTerrain t = rnr_motion_road(g,&p);
            if (!open_line(g,t)) goto release;
            if (t.tile == RNR_FALL_TILE) continue;
            if (abs(t.height+1-o->z) > 8) goto release;
            o->z = (int16_t)(t.height+1);
            unsigned seat = catch_car(r,o);
            if (seat == RNR_HIT_NO_TARGET) continue;
            o->target = (uint8_t)seat;
            o->vx = o->vy = 0;
            o->life = REEL;
            attach(o,&r->cars[seat]);
            break;
        }
    }
    int32_t x = o->x-8*256, y = o->y-12*256;
    if (!o->life || !within((x-v->x)/256,(y-v->y)/128,REACH)) goto release;
    if ((!owner->air || !g->legacy_grapple) && !clear_path(g,v,x,y,o->target < 4)) goto release;
    if (o->life == REEL) e->latch |= 1u << o->owner;
    return;
release:
    memset(o,0,sizeof *o);
}

static int8_t approach(int current, int target, int force) {
    if (target > current+force) return (int8_t)(current+force);
    if (target < current-force) return (int8_t)(current-force);
    return (int8_t)target;
}

/* Sweep at the same scale as vehicle integration. A full pull can cross
   the inner edge of a bend in one update, so check along the way. */
static int room(const RnrGrid *g, const RnrVehicle *v, int vx, int vy) {
    for (int n = 1; n <= 4; ++n) {
        RnrVehicle p = {.x=v->x+vx*16*n,.y=v->y+vy*8*n};
        if (!rnr_motion_clear(g,rnr_motion_road(g,&p))) return 0;
    }
    return 1;
}

/* Slide along the closest clear tangent instead of reflecting the car
   into the winch again. Only the component along the wall survives,
   with friction halving that speed. Never advance a checkpoint here. */
static int grind(const RnrGrid *g, RnrRaceCar *c) {
    RnrVehicle *v = &c->vehicle;
    if (c->air || room(g,v,v->vx,v->vy) || !rnr_motion_clear(g,c->road)) return 0;
    int best = 0, vx = 0, vy = 0;
    for (unsigned i = 0; i < 8; ++i) {
        int x = rnr_vehicle_sine(i+4), y = rnr_vehicle_sine(i);
        int along = (v->vx*x + v->vy*y)/256;
        if (abs(along) <= best) continue;
        int dx = along*x/512, dy = along*y/512;
        if (room(g,v,dx,dy)) {
            best = abs(along);
            vx = dx;
            vy = dy;
        }
    }
    v->vx = (int8_t)vx;
    v->vy = (int8_t)vy;
    unsigned dir = v->heading >> 1;
    v->speed = (int8_t)((vx*rnr_vehicle_sine(dir+4)-vy*rnr_vehicle_sine(dir))/256);
    return 1;
}

/* At the end of a jet-assisted pull, ease off the force across the
   landing lane. Keep the speed down the road. Otherwise a diagonal
   pass can launch the car into the far wall before it can steer. */
static void ease_across(const RnrRaceCar *target, int distance, int *vx, int *vy) {
    int step = target->next - target->road.cell;
    if (distance >= 42 || (abs(step) != 1 && abs(step) != 8)) return;
    int sign = abs(step) == 8 ? 1 : -1;
    int across = *vx + sign*(*vy);
    int limit = distance > 24 ? 24 + 2*(distance-24) : 24;
    if (abs(across) <= limit) return;
    int excess = (across + (across < 0 ? limit : -limit))/2;
    *vx -= excess;
    *vy -= sign*excess;
}

/* Ramp tension over the first four updates. Limit the relative speed to
   twenty world pixels per update, below the width of the contact window.
   A deflected car can still be steered, hit a wall, or use its jump jets. */
void rnr_hook_pull(RnrRace *r, const RnrGrid *g, RnrRaceEvents *e) {
    for (unsigned k = 0; k < RNR_OBJECT_SLOTS; ++k) {
        RnrRaceObject *o = &r->objects[k];
        if (o->kind != RNR_HOOK || o->target >= 4 || o->owner >= 4) continue;
        RnrRaceCar *a = &r->cars[o->owner], *b = &r->cars[o->target];
        if (!linked(g,o,a,b)) continue;
        /* An old save can resume with a jet already beyond the target. */
        if (!g->legacy_grapple && passed(o,a,b)) {
            memset(o,0,sizeof *o);
            continue;
        }
        int previous = o->scraping;
        o->scraping = 0;
        RnrVehicle *v = &a->vehicle, *t = &b->vehicle;
        int dx = (t->x-v->x)/256, dy = (t->y-v->y)/128;
        int distance = length(dx,dy);
        int force = o->life > REEL-4 ? 10 + 4*(REEL-o->life) : 24;
        /* Older replays aimed beyond the target and reeled back on descent. */
        int fly = g->legacy_grapple && jetting(o) &&
                  (a->vz < 128 || (int)a->height-b->height > 12*256);
        if (!fly || distance > 36) {
            t->vx = approach(t->vx,-16*dx/distance,force);
            t->vy = approach(t->vy,-16*dy/distance,force);
        }
        if (fly) {
            dx += o->jet_dx;
            dy += o->jet_dy;
            distance = length(dx,dy);
            if (distance < 40) distance = 40;
        }
        int vx = 60*dx/distance, vy = 60*dy/distance;
        if (!g->legacy_grapple && jetting(o)) ease_across(b,distance,&vx,&vy);
        v->vx = approach(v->vx,vx,force);
        v->vy = approach(v->vy,vy,force);
        if (grind(g,a)) o->scraping |= 1u << o->owner;
        if (grind(g,b)) o->scraping |= 1u << o->target;
        e->crash |= (uint8_t)(o->scraping & ~previous);
        if (!(o->phase & 3)) e->skid |= (uint8_t)o->scraping;
    }
}

/* Only a real collision between the two cars earns a hook impact. */
unsigned rnr_hook_contact(RnrRace *r, unsigned a, unsigned b) {
    for (unsigned k = 0; k < RNR_OBJECT_SLOTS; ++k) {
        RnrRaceObject *o = &r->objects[k];
        if (o->kind != RNR_HOOK || !((o->owner == a && o->target == b) ||
                                     (o->owner == b && o->target == a))) continue;
        attach(o,&r->cars[o->target]);
        sparks(o);
        return o->owner;
    }
    return RNR_GRID_SEATS;
}

/* Only a jet fired by the winch owner after the hook bites carries the
   cable into the air. The lap system can spend its jet flag mid-flight. */
void rnr_hook_jet(RnrRace *r, unsigned seat) {
    for (unsigned k = 0; k < RNR_OBJECT_SLOTS; ++k) {
        RnrRaceObject *o = &r->objects[k];
        if (o->kind != RNR_HOOK) continue;
        if (o->owner == seat && o->target < 4) {
            const RnrVehicle *a = &r->cars[seat].vehicle, *b = &r->cars[o->target].vehicle;
            int dx = (b->x-a->x)/256, dy = (b->y-a->y)/128;
            int distance = length(dx,dy);
            o->jet_dx = (int16_t)(32*dx/distance);
            o->jet_dy = (int16_t)(32*dy/distance);
            o->scraping &= ~(1u << seat);
        } else if (o->owner == seat || o->target == seat) {
            memset(o,0,sizeof *o);
        }
    }
}

void rnr_hook_release(RnrRace *r, unsigned seat) {
    for (unsigned k = 0; k < RNR_OBJECT_SLOTS; ++k) {
        RnrRaceObject *o = &r->objects[k];
        if (o->kind == RNR_HOOK && (o->owner == seat || o->target == seat))
            memset(o,0,sizeof *o);
    }
}
