/* One deterministic gameplay pass per car update. All persistent state is
   part of the race. The immutable course supplies geometry and equipment. */
#include "rnr_events10.h"
#include "rnr_equipment.h"
#include "rnr_motion10.h"
#include "rnr_hook.h"
#include "rnr_damage.h"
#include "rnr_object_hit.h"
#include "rnr_object_motion.h"
#include "rnr_object_spawn.h"
#include "rnr_pickup.h"
#include "rnr_respawn.h"
#include "rnr_rival.h"
#include <stdlib.h>
#include <string.h>

enum { PIT_CREW = 1, RESERVE = 2 };
enum { CLAW, PLASMA, OIL, ROGUE, SUNDOG, SCATTER, NITRO, JETS };
/* Slots own buttons and stock. Equipment determines aim and cooldown. */
static const uint16_t buttons[3] = {RACE_Y,RACE_A,RACE_X};
enum { FORWARD_SHOT, REAR_SHOT, SPEED_BOOST, JET_JUMP, GRAPPLE, FLAME, ACTION_COUNT };
static const uint8_t actions[RNR_EQUIPMENT_COUNT] = {
    [CLAW]=REAR_SHOT, [PLASMA]=FORWARD_SHOT, [OIL]=REAR_SHOT, [ROGUE]=FORWARD_SHOT,
    [SUNDOG]=FORWARD_SHOT, [SCATTER]=REAR_SHOT, [NITRO]=SPEED_BOOST, [JETS]=JET_JUMP,
    [RNR_MINIGUN]=FORWARD_SHOT, [RNR_DYNAMITE]=REAR_SHOT, [RNR_GRAPPLE]=GRAPPLE, [RNR_INFERNO]=FLAME
};
enum { FLASH = 8, SMOKE, DEBRIS, TRAIL };
enum { HAZARD_HIT, PROJECTILE, BULLET, BLAST };
enum { NOTICE_TIME = 20, DROP_GRACE = 20, OIL_DELAY = 2, BOOST_TIME = 20, NO_OWNER = 255 };
#define DROP_COUNT (sizeof(((RnrRace *)0)->drops) / sizeof(RnrRaceDrop))

int rnr_damage_table(uint8_t out[RNR_DAMAGE_COUNT], const uint8_t *data, size_t size) {
    static const uint8_t defaults[RNR_DAMAGE_COUNT] = {
        [CLAW]=4, [PLASMA]=4, [ROGUE]=6, [SUNDOG]=2, [SCATTER]=2,
        [RNR_MINIGUN]=1, [RNR_DYNAMITE]=8, [RNR_INFERNO]=1
    };
    if (!data && !size) { data = defaults; size = sizeof defaults; }
    else {
        if (!data || (size != RNR_DAMAGE_COUNT && size != RNR_DYNAMITE+1) ||
            data[NITRO] || data[JETS] || (size > RNR_GRAPPLE && data[RNR_GRAPPLE])) return 0;
        for (unsigned i = 0; i < size; ++i) if (data[i] > 24) return 0;
    }
    memcpy(out,data,size);
    if (size < sizeof defaults) memcpy(out+size,defaults+size,sizeof defaults-size);
    return 1;
}

static int whole(int32_t n) {
    /* Arithmetic shift, including the fractional part of negative positions. */
    return n / 256 - (n % 256 < 0);
}

static int32_t coordinate(int32_t n, int16_t velocity) {
    uint32_t u = rnr_object_coordinate((uint32_t)n,(uint16_t)velocity);
    return (int32_t)(u ^ 0x800000u) - 0x800000;
}

static int active(const RnrRaceCar *c) {
    return c->hp && c->laps && !c->fall && !c->wreck && !c->returning;
}

static RnrRaceObject *allocate(RnrRace *r, int cosmetic) {
    unsigned used = 0;
    RnrRaceObject *first = NULL;
    for (unsigned i = 0; i < RNR_OBJECT_SLOTS; ++i) {
        if (r->objects[i].kind) ++used;
        else if (!first) first = &r->objects[i];
    }
    if (!first || rnr_object_full((uint16_t)used,cosmetic)) return NULL;
    memset(first,0,sizeof(*first));
    first->owner = NO_OWNER;
    first->target = RNR_HIT_NO_TARGET;
    first->size = 16;
    return first;
}

static void smoke(RnrRace *r, int32_t x, int32_t y, int z, const RnrVehicle *v) {
    RnrRaceObject *o = allocate(r,1);
    if (!o) return;
    o->kind = SMOKE;
    o->x = x;
    o->y = y;
    o->z = (int16_t)z;
    if (v) {
        o->vx = (int16_t)rnr_object_trail_velocity((uint8_t)v->vx,0);
        o->vy = (int16_t)rnr_object_trail_velocity((uint8_t)v->vy,1);
        o->vz = 3;
    }
    o->life = v ? 9 : 4;
    o->tile = (uint8_t)rnr_object_smoke(0);
    o->attr = 0x3b;
}

static void fragments(RnrRace *r, const RnrRaceCar *c, uint8_t model) {
    unsigned pattern = rnr_debris_pattern(model,(uint8_t)rnr_race_random(r));
    for (unsigned i = 0; i < 4; ++i) {
        RnrRaceObject *o = allocate(r,1);
        if (!o) break;
        o->kind = DEBRIS;
        o->x = c->vehicle.x + ((i & 1) ? 12 : 4)*256;
        o->y = c->vehicle.y + ((i & 2) ? 18 : 6)*256;
        o->z = (int16_t)(c->height >> 8);
        o->vx = (int16_t)rnr_debris_velocity((uint8_t)rnr_race_random(r));
        o->vy = (int16_t)rnr_debris_velocity((uint8_t)rnr_race_random(r));
        o->vz = (int16_t)rnr_debris_lift((uint8_t)rnr_race_random(r));
        o->tile = (uint8_t)(128 + 2*((pattern+i)&7));
        o->attr = 0x3d;
        o->life = 48;
    }
}

static void wreck(RnrRace *r, const RnrGrid *g, unsigned i, RnrRaceEvents *e) {
    RnrRaceCar *c = &r->cars[i];
    c->burn = c->heat_delay = c->flaming = c->burn_owner = 0;
    c->hp = 0;
    c->wreck = RNR_WRECK_TICKS;
    c->half_hit = c->gun_burst = c->gun_phase = 0;
    c->boost = c->jet = 0;
    c->vehicle.speed = c->vehicle.vx = c->vehicle.vy = 0;
    e->wreck |= 1u << i;
    fragments(r,c,g->cars[i].model);
}

void rnr_attack_credit(RnrRace *r, RnrRaceEvents *e, unsigned owner, unsigned victim) {
    if (owner != victim && owner < r->humans) {
        r->cars[owner].bonus += 1000;
        e->knockout |= 1u << owner;
    } else if (owner == 1 && r->humans == 1 && victim == 0) {
        /* $81:80CC skips the entire call for owners 2 and 3. */
        e->hammered |= 1u << victim;
    }
}

static void strike(RnrRace *r, const RnrGrid *g, RnrRaceEvents *e,
                   unsigned i, unsigned half_hp, unsigned owner, int impact) {
    RnrRaceCar *c = &r->cars[i];
    if (!active(c) || c->invincible) return;
    e->hit |= 1u << i;
    /* HP is rounded up for the classic gauge. Half damage belongs to the
       target, so changing shooters or mixing weapons never discards it. */
    half_hp += c->half_hit;
    c->half_hit = (uint8_t)(half_hp & 1);
    c->hp = rnr_damage_hit(c->hp,(uint8_t)(half_hp/2)).hp;
    if (!c->hp) {
        if (impact != HAZARD_HIT) rnr_attack_credit(r,e,owner,i);
        wreck(r,g,i,e);
    } else if (impact == PROJECTILE) {
        c->air = 1;
        c->vehicle.jet_flight = c->vehicle.burst = c->vehicle.slide = 0;
        c->vz = rnr_damage_lift(c->vz);
        c->vehicle.heading = rnr_damage_heading(c->vehicle.heading,2);
    }
}

/* $80:9A21 finishes the descent before triggering the ordinary explosion.
   The car keeps its place and lap credit even if the race ended in flight. */
static void recover(RnrRace *r, const RnrGrid *g, unsigned i, RnrRaceEvents *e) {
    RnrRaceCar *c = &r->cars[i];
    RnrVehicle *v = &c->vehicle;
    if (c->fall) {
        c->jet = c->boost = c->vz = 0;
        c->air = 0;
        c->height = 0;
        /* Motion already advanced the car on the missed landing.
           The first fall step belongs to the following update. */
        if (!c->tow) {
            c->tow = 1;
            return;
        }
        RnrFall f = rnr_fall_step(c->fall,(uint8_t)v->vx,(uint8_t)v->vy);
        v->vx = (int8_t)f.vx;
        v->vy = (int8_t)f.vy;
        rnr_vehicle_integrate(v);
        c->fall = f.remaining;
        if (!c->fall) wreck(r,g,i,e);
        return;
    }
    if (c->wreck) {
        if (--c->wreck) return;
        if (c->laps) {
            c->returning = c->tow ? RNR_RETURN_DELAY : RNR_WRECK_DELAY;
            if (c->tow) c->air = 1;
        }
        c->tow = 0;
        if (!c->laps) return;
    }
    if (!c->returning) {
        wreck(r,g,i,e);
        return;
    }
    if (c->returning == RNR_RETURN_DELAY && c->air &&
        !rnr_vehicle_recover(v,(int16_t)whole(c->safe_x),(int16_t)whole(c->safe_y))) {
        rnr_vehicle_integrate(v);
        return;
    }
    c->returning = rnr_respawn_tick(0,c->laps,c->returning);
    if (c->returning) return;
    memset(v,0,sizeof(*v));
    v->x = c->safe_x;
    v->y = c->safe_y;
    v->heading = c->safe_heading;
    c->road = rnr_motion_road(g,v);
    c->previous = c->safe_cell;
    c->next = g->exits[c->road.cell];
    c->height = (uint16_t)(rnr_respawn_height(c->road.height,c->air) * 256u);
    c->vz = c->air ? RNR_RETURN_LIFT : 0;
    c->hp = g->cars[i].hp;
    c->invincible = RNR_FALL_COOLDOWN;
    c->terrain_time = c->cooldown = c->coast = c->power = 0;
    c->stalled = c->wrong_way = 0;
    e->return_car |= 1u << i;
}

static uint16_t item_x(const RnrRaceCar *c) {
    return rnr_pickup_x((uint16_t)whole(c->vehicle.x));
}

static uint16_t item_y(const RnrGrid *g, const RnrRaceCar *c) {
    return rnr_pickup_y((uint16_t)whole(c->vehicle.y),(uint16_t)g->pickup_offset,
                        c->road.height,0,1);
}

/* Probe center, left, right, up and down. Course storage order does not
   decide between adjacent items. Blanking one entry removes both halves. */
static int contact(int x, int y, int col, int row) {
    if (y == row) {
        if (x == col || x == col+1) return 0;
        if (x == col+2) return 1;
        if (x == col-1) return 2;
    } else if (x == col || x == col+1) {
        if (y == row+1) return 3;
        if (y == row-1) return 4;
    }
    return 5;
}

static void pickup(RnrRace *r, const RnrGrid *g, unsigned i, RnrRaceEvents *e) {
    RnrRaceCar *c = &r->cars[i];
    const RnrGridCar *base = &g->cars[i];
    if ((uint8_t)((c->height >> 8) - c->road.height) >= 17) return;
    int x = item_x(c), y = item_y(g,c), best = 5;
    unsigned item = 0;
    uint16_t tile = 0;
    for (unsigned k = 0; k < g->item_count; ++k) {
        if (r->taken[k] == 1) continue;
        const RnrRaceItem *p = &g->items[k];
        int order = contact(x,y,p->col,p->row);
        if (order < best) {
            best = order;
            tile = p->tile;
            item = k;
        }
    }
    for (unsigned k = 0; k < DROP_COUNT; ++k) {
        const RnrRaceDrop *p = &r->drops[k];
        if (!p->tile) continue;
        int order = contact(x,y,p->col,p->row);
        if (order < best) {
            best = order;
            tile = p->tile;
            item = RNR_GRID_ITEMS+k;
        }
    }
    if (!tile) return;
    if (tile == RNR_TILE_OIL || tile == RNR_TILE_HAZARD) {
        /* A burning patch is handled by the fire pass, even when two
           slicks overlap or a nearby pickup wins the normal contact test. */
        if (tile == RNR_TILE_OIL && (item < RNR_GRID_ITEMS ? r->taken[item] >= 2 :
            r->drops[item-RNR_GRID_ITEMS].oil_hits >= 16)) return;
        if (c->shield || c->air || c->invincible) return;
        if (tile == RNR_TILE_OIL) {
            RnrVehicle *v = &c->vehicle;
            if (base->model < 2 || (uint8_t)v->speed < 10) return;
            if (!v->slip) {
                c->oil = (uint8_t)((rnr_race_random(r)&1)*2);
                v->slip = 10;
            } else if (v->slip < 254) v->slip += 2;
            v->heading = rnr_oil_heading(v->heading,c->oil);
            /* The slick keeps steering cars on later passes. Only a
               driver-placed slick can deal damage, once per car. */
            if (item >= RNR_GRID_ITEMS && g->damage[OIL]) {
                RnrRaceDrop *slick = &r->drops[item-RNR_GRID_ITEMS];
                if (!(slick->oil_hits & (1u << i))) {
                    slick->oil_hits |= (uint8_t)(1u << i);
                    strike(r,g,e,i,g->damage[OIL],NO_OWNER,HAZARD_HIT);
                }
            }
            return;
        }
        c->vehicle.jet_flight = c->vehicle.burst = c->vehicle.slide = 0;
        c->vz = rnr_damage_lift(c->vz);
        c->air = 1;
        strike(r,g,e,i,item < RNR_GRID_ITEMS ? 2*RNR_HAZARD_DAMAGE : g->damage[CLAW],
               NO_OWNER,HAZARD_HIT);
        if (!c->hp) e->mine |= 1u << i;
    } else {
        if (tile == RNR_TILE_REPAIR) {
            c->burn = c->burn_owner = 0;
            c->hp = rnr_pickup_repair(base->armor,base->hp,NULL);
            c->half_hit = 0;
        } else if (tile == RNR_TILE_CHARGE) {
            for (unsigned j = 0; j < 3; ++j) {
                if (base->equipment[j] == RNR_INFERNO) {
                    unsigned n = c->charges[j] + RNR_FUEL;
                    c->charges[j] = n > RNR_FUEL_MAX ? RNR_FUEL_MAX : (uint8_t)n;
                } else if (base->equipment[j] == RNR_MINIGUN) {
                    unsigned n = c->charges[j] + RNR_MINIGUN_ROUNDS;
                    c->charges[j] = (uint8_t)(n > RNR_MINIGUN_MAX ? RNR_MINIGUN_MAX : n);
                } else c->charges[j] = rnr_pickup_charge(c->charges[j]);
            }
        } else if (tile != RNR_TILE_MONEY) return;
        if (i < r->humans) {
            if (tile == RNR_TILE_MONEY) c->bonus += 1000;
            if (base->ability == PIT_CREW && tile != RNR_TILE_REPAIR &&
                (c->hp < base->hp || (c->half_hit && c->hp == base->hp))) {
                if (c->hp+2 > base->hp) {
                    c->hp = base->hp;
                    c->half_hit = 0;
                } else c->hp += 2;
            }
            /* Reserve restores the X slot, whatever is installed there. */
            if (base->ability == RESERVE && tile != RNR_TILE_CHARGE) {
                unsigned limit = rnr_equip_ammo(base->equipment[2],base->charges[2]);
                if (c->charges[2] < limit) {
                    unsigned n = c->charges[2] + rnr_equip_ammo(base->equipment[2],1);
                    c->charges[2] = (uint8_t)(n > limit ? limit : n);
                }
            }
            c->pickup = tile;
            c->pickup_time = NOTICE_TIME;
            e->pickup |= 1u << i;
        }
    }
    if (item < RNR_GRID_ITEMS) r->taken[item] = 1;
    else r->drops[item-RNR_GRID_ITEMS] = (RnrRaceDrop){0};
}

static int try_drop(RnrRace *r, const RnrGrid *g, RnrRaceCar *c, unsigned gear,
                    unsigned x, unsigned y) {
    if (x >= 383 || y >= 114) return 0;
    if (gear == OIL) {
        for (unsigned col = x; col <= x+1; ++col)
            if (g->oil_blocked[y][col/8] & (1u << (col&7))) return 0;
    }
    for (unsigned i = 0; i < g->item_count; ++i) {
        const RnrRaceItem *p = &g->items[i];
        if (r->taken[i] != 1 && p->row == y && x <= p->col+1u && p->col <= x+1u) return 0;
    }
    RnrRaceDrop *free_drop = NULL;
    for (unsigned i = 0; i < DROP_COUNT; ++i) {
        RnrRaceDrop *p = &r->drops[i];
        if (!p->tile) {
            if (!free_drop) free_drop = p;
        } else if (p->row == y && x <= p->col+1u && p->col <= x+1u) return 0;
    }
    if (!free_drop) return 0;
    free_drop->col = (uint16_t)x;
    free_drop->row = (uint16_t)y;
    free_drop->cell = c->road.cell;
    free_drop->u = c->road.u;
    free_drop->v = c->road.v;
    free_drop->oil_hits = 0;
    free_drop->tile = gear == CLAW ? RNR_TILE_HAZARD : RNR_TILE_OIL;
    c->shield = DROP_GRACE;
    return 1;
}

/* Project a point behind the rear bumper in the vehicle's 16 directions.
   World Y advances half as far as X. Sample the road there before spending
   a charge so a stick cannot hang in midair over the edge of a ramp. */
static int plant(RnrRace *r, const RnrGrid *g, unsigned seat) {
    static const int8_t cosine[16] = {16,15,11,6,0,-6,-11,-15,-16,-15,-11,-6,0,6,11,15};
    const RnrVehicle *v = &r->cars[seat].vehicle;
    unsigned h = (v->heading & 31) >> 1;
    RnrVehicle pos = {.x=v->x-cosine[h]*256,.y=v->y-cosine[(h+4)&15]*128};
    RnrTerrain road = rnr_motion_road(g,&pos);
    if (road.tile == RNR_FALL_TILE) return 0;
    RnrRaceObject *o = allocate(r,0);
    if (!o) return 0;
    o->kind = RNR_DYNAMITE_STICK;
    o->owner = (uint8_t)seat;
    o->life = RNR_FUSE_TICKS;
    o->tile = RNR_DYNAMITE_TILE;
    o->x = pos.x + 8*256;
    o->y = pos.y + 12*256;
    o->z = road.height;
    return 1;
}

static int place_drop(RnrRace *r, const RnrGrid *g, unsigned seat, unsigned gear) {
    RnrRaceCar *c = &r->cars[seat];
    if (c->air || c->road.tile == RNR_FALL_TILE) return 0;
    if (gear == RNR_DYNAMITE) return plant(r,g,seat);
    if (gear == OIL && seat >= r->humans && c->road.cell < 64) {
        /* An automated driver should not make its own jump run-up
           impassable on later laps. Human drivers can still choose to. */
        unsigned next = g->exits[c->road.cell];
        if (g->grid[16*c->road.cell+13] == 1 ||
            ((c->road.tile == 4 || c->road.tile == 5) && next < 64 &&
             g->grid[16*next] == RNR_FALL_TILE)) return 0;
    }
    unsigned x = item_x(c), y = item_y(g,c);
    if (try_drop(r,g,c,gear,x,y)) return 1;
    /* $80:E0D3 tries two neighboring starts for the two-tile slick.
       A blocked attempt spends nothing and can retry while held. */
    return gear == OIL && (try_drop(r,g,c,gear,x+1,y) || (x && try_drop(r,g,c,gear,x-1,y)));
}

static int8_t cap_road_speed(int8_t speed) {
    return speed < -10 ? -10 : speed > 10 ? 10 : speed;
}

static void surface(RnrRace *r, const RnrGrid *g, unsigned i, RnrRaceEvents *e) {
    /* Three rectangular patches in the local axes of each straight.
       The course compiler has already resolved each planet's surface. */
    static const uint8_t bounds[6][4] = {
        {47,110,108,148}, {64,112,59,100}, {49,108,14,49},
        {14,46,53,111}, {57,96,68,126}, {105,144,53,111}
    };
    static const int8_t dx[4] = {48,-48,-48,48}, dy[4] = {48,48,-48,-48};
    RnrRaceCar *c = &r->cars[i];
    RnrVehicle *v = &c->vehicle;
    if (c->terrain_time) {
        --c->terrain_time;
        v->vx = dx[c->terrain_direction & 3];
        v->vy = dy[c->terrain_direction & 3];
    }
    RnrTerrain road = c->road;
    if (c->air || road.cell >= 64 || (road.tile != 4 && road.tile != 5)) return;
    const uint8_t *cell = &g->grid[16*road.cell];
    if (!cell[14] || cell[14] > 3) return;
    const uint8_t *b = bounds[(road.tile - 4)*3 + cell[14]-1];
    if (road.u < b[0] || road.u >= b[1] || road.v < b[2] || road.v >= b[3]) return;
    /* A marked cell is larger than its actual hazard. Only a touchdown
       inside the patch forfeits the bonus. */
    if (cell[15]) e->land &= ~(1u << i);
    switch (cell[15]) {
    case 1:
        if (!v->slip && g->cars[i].model != 1 && (uint8_t)v->speed >= 10) {
            v->slip = (uint8_t)(v->speed < 0 ? -v->speed : v->speed);
            e->spin |= 1u << i;
        }
        break;
    case 2:
        v->vx = cap_road_speed(v->vx);
        v->vy = cap_road_speed(v->vy);
        break;
    case 3: case 4:
        c->terrain_direction = (uint8_t)(road.tile - 4 + (cell[15] == 4 ? 2 : 0));
        c->terrain_time = 10;
        e->warp |= 1u << i;
        break;
    case 7:
        if (!c->damage_delay && !c->invincible) {
            c->damage_delay = RNR_TERRAIN_DELAY;
            strike(r,g,e,i,2*RNR_TERRAIN_DAMAGE,NO_OWNER,HAZARD_HIT);
        }
        break;
    }
}

/* The two attachment points follow the drawn pose. Axes are projected
   differently and each speed class rounds its components independently. */
static int launch(RnrRace *r, unsigned i, unsigned gear) {
    static const int16_t vx[2][16] = {
        {3000,3000,2983,2883,2718,2718,1763,623,0,0,-623,-1763,-2718,-2718,-2883,-2983},
        {4500,4500,4475,4325,4078,4078,2645,935,0,0,-935,-2645,-4078,-4078,-4325,-4475}
    };
    static const int16_t vy[2][16] = {
        {0,0,-313,-826,-1267,-1267,-2427,-2934,-3000,-3000,-2934,-2427,-1267,-1267,-826,-313},
        {0,0,-470,-1240,-1901,-1901,-3640,-4401,-4500,-4500,-4401,-3640,-1901,-1901,-1240,-470}
    };
    static const int8_t x[2][32] = {
        {22,22,22,21,19,19,15,12,8,8,3,0,-4,-4,-6,-7, -7,-7,-7,-6,-5,-5,-3,0,8,8,15,18,20,20,21,22},
        {-5,-5,-5,-4,-2,-2,0,3,8,8,12,15,17,17,19,20, 20,20,20,20,18,18,15,12,8,8,3,0,-3,-3,-5,-5}
    };
    static const int8_t y[2][32] = {
        {17,17,10,7,7,7,3,-1,-3,-3,-1,3,7,7,7,10, 17,17,23,23,28,28,28,32,29,29,32,28,28,28,23,23},
        {7,7,8,9,10,10,11,12,13,13,12,11,10,10,9,8, 7,7,7,4,3,3,0,0,-2,-2,0,0,3,3,4,7}
    };
    static const uint8_t frame[16] = {72,72,72,70,70,70,68,66,64,64,66,68,70,70,70,72};
    RnrRaceCar *c = &r->cars[i];
    RnrVehicle *v = &c->vehicle;
    RnrRaceObject *o = allocate(r,0);
    if (!o) return 0;
    unsigned h = v->heading & 31;
    int sign = h < 16 ? 1 : -1;
    unsigned j = h & 15;
    o->kind = gear == RNR_MINIGUN ? RNR_TRACER : (uint8_t)gear;
    o->owner = (uint8_t)i;
    o->life = gear == RNR_MINIGUN ? RNR_TRACER_LIFE : gear == ROGUE ? 50 : gear == SUNDOG ? 5 : 40;
    o->x = v->x + x[gear == SCATTER][h]*256;
    o->y = v->y + y[gear == SCATTER][h]*256;
    o->z = (int16_t)((c->height >> 8)+1);
    if (gear != SCATTER) {
        unsigned fast = gear == PLASMA || gear == RNR_MINIGUN;
        o->vx = (int16_t)(sign * vx[fast][j]);
        o->vy = (int16_t)(sign * vy[fast][j]);
    }
    if (gear == RNR_MINIGUN) {
        o->tile = RNR_TRACER_TILE;
        o->attr = 0x3a;
    } else if (gear == SUNDOG || gear == SCATTER) {
        o->tile = gear == SUNDOG ? 108 : 110;
        o->attr = 0x3d;
    } else {
        o->tile = (uint8_t)(frame[j] + (gear == PLASMA ? 10 + (frame[j] >= 70 ? 16 : 0) : 0));
        o->attr = (uint8_t)(0x2d | (h >= 8 && h < 24 ? 64 : 0) | (h >= 19 && h <= 30 ? 128 : 0));
    }
    return 1;
}

static RnrObjectPoint point(const RnrRaceObject *o) {
    return (RnrObjectPoint){(uint16_t)whole(o->x),(uint16_t)whole(o->y),(uint16_t)o->z};
}

static RnrObjectCar body(const RnrRaceCar *c) {
    return (RnrObjectCar){(uint16_t)whole(c->vehicle.x),(uint16_t)whole(c->vehicle.y),
                          (uint8_t)(c->height >> 8),active(c) && !c->invincible ? c->hp : 0,c->laps};
}

static unsigned target(const RnrRace *r, const RnrRaceObject *o) {
    uint16_t scores[4];
    for (unsigned i = 0; i < 4; ++i) {
        RnrObjectCar c = body(&r->cars[i]);
        if (rnr_object_eligible(i,o->owner,c.hp,c.laps) != RNR_HIT_OVERLAP) scores[i] = 0xffff;
        else {
            if (i == o->target) return i;
            scores[i] = rnr_object_distance(c,point(o));
        }
    }
    return rnr_object_nearest(scores);
}

static void flash(RnrRaceObject *o, int short_flash) {
    o->size = 32;
    o->life = short_flash ? 3 : 5;
    o->kind = FLASH;
    o->phase = 0;
    o->x -= 4*256;
    o->y -= 8*256;
    o->tile = (uint8_t)rnr_object_flash(0,short_flash);
    o->attr = 0x3a;
}

static void split(RnrRace *r, const RnrRaceObject *o) {
    static const int16_t vx[] = {0,-346,346}, vy[] = {-500,200,200};
    for (unsigned j = 0; j < RNR_OBJECT_CHILDREN; ++j) {
        RnrRaceObject *child = allocate(r,0);
        if (!child) return;
        *child = *o;
        child->vx = vx[j];
        child->vy = vy[j];
        child->life = (uint16_t)(o->life-1);
        child->phase = 1;
    }
}

static void effects(RnrRace *r, RnrRaceObject *o, const RnrGrid *g) {
    if (o->kind == RNR_SPARK || o->kind == RNR_DYNAMITE_BLAST) {
        ++o->phase;
        return;
    }
    if (o->kind == FLASH) {
        unsigned stage = ++o->phase;
        o->tile = (uint8_t)rnr_object_flash(stage,stage+o->life == 3);
        return;
    }
    if (o->kind == SMOKE) {
        o->z += o->vz;
        o->x = coordinate(o->x,o->vx);
        o->y = coordinate(o->y,o->vy);
        o->tile = (uint8_t)rnr_object_smoke((++o->phase)/3);
        return;
    }
    if (o->kind == TRAIL) return;
    o->x = coordinate(o->x,o->vx);
    o->y = coordinate(o->y,o->vy);
    o->z = (int16_t)rnr_object_elevate((uint16_t)o->z,(uint16_t)o->vz).height;
    RnrVehicle pos = {.x=o->x,.y=o->y};
    uint8_t floor = rnr_motion_road(g,&pos).height;
    RnrObjectContact contact = rnr_object_contact((uint16_t)o->z,floor,o->phase);
    if (contact == RNR_OBJECT_REST) {
        memset(o,0,sizeof(*o));
        return;
    }
    if (contact == RNR_OBJECT_BOUNCE) {
        o->z = floor;
        o->phase = 1;
        o->vz = (int16_t)rnr_object_bounce((uint16_t)o->vz);
    } else o->vz = (int16_t)rnr_object_gravity((uint16_t)o->vz);
    o->attr = (uint8_t)(0x3d | (rnr_object_debris_index(o->life) << 5));
    for (unsigned i = 0; i < 4; ++i) {
        RnrRaceCar *c = &r->cars[i];
        if (active(c) && !c->invincible &&
            rnr_object_overlap(body(c),point(o),RNR_HIT_REVERSE) == RNR_HIT_OVERLAP) {
            c->vehicle.vx = (int8_t)rnr_object_reverse((uint8_t)c->vehicle.vx);
            c->vehicle.vy = (int8_t)rnr_object_reverse((uint8_t)c->vehicle.vy);
            break;
        }
    }
}

static int projectile(unsigned kind) {
    return (kind && kind < FLASH) || kind == RNR_TRACER;
}

static int near_stick(const RnrVehicle *v, const RnrRaceObject *o, int radius) {
    int dx = v->x + 8*256 - o->x, dy = v->y + 12*256 - o->y;
    /* Reject distant coordinates before squaring the 16.8 deltas. */
    radius *= 256;
    return dx >= -radius && dx <= radius && dy >= -radius && dy <= radius &&
           dx*dx + dy*dy <= radius*radius;
}

/* Convert the same slot to a harmless animation, even in a full pool.
   Sample all four cars once, including the driver who planted the stick. */
static void detonate(RnrRace *r, const RnrGrid *g, RnrRaceObject *o, RnrRaceEvents *e) {
    o->kind = RNR_DYNAMITE_BLAST;
    o->tile = RNR_BLAST_TILE;
    o->life = RNR_BLAST_TICKS;
    o->phase = 0;
    if (o->owner < 4) e->detonate |= 1u << o->owner;
    for (unsigned i = 0; i < 4; ++i) {
        RnrRaceCar *c = &r->cars[i];
        if (!active(c) || c->invincible || c->air ||
            rnr_object_gap(c->height >> 8,(uint16_t)o->z) >= RNR_HIT_NORMAL.z) continue;
        RnrVehicle *v = &c->vehicle;
        if (!near_stick(v,o,RNR_BLAST_RADIUS)) continue;
        strike(r,g,e,i,g->damage[RNR_DYNAMITE],o->owner,BLAST);
        if (!c->hp) continue;
        /* Shove survivors outward, keeping a quarter of their momentum.
           Split cars exactly on the stick by seat without drawing RNG. */
        int dx = v->x + 8*256 - o->x, dy = v->y + 12*256 - o->y;
        int ax = dx < 0 ? -dx : dx, ay = dy < 0 ? -dy : dy;
        if (!ax && !ay) { dx = (i & 1) ? 1 : -1; ax = 1; }
        int scale = ax > 2*ay ? ax : 2*ay;
        v->vx = (int8_t)(v->vx/4 + 32*dx/scale);
        v->vy = (int8_t)(v->vy/4 + 64*dy/scale);
        v->heading = rnr_damage_heading(v->heading,dx < 0 ? 28 : 4);
        if (v->slip < 10) v->slip = 10;
        c->air = 1;
        c->vz = 14;
        e->spin |= 1u << i;
    }
}

/* The cone follows the nose, not velocity. Sample the same road and
   solid walls as a car. An empty tile or a bridge blocks the stream. */
int rnr_flame_clear(const RnrGrid *g, const RnrRaceCar *c, int dx, int dy) {
    RnrVehicle p = {.x=c->vehicle.x+dx*256,.y=c->vehicle.y+dy*128};
    RnrTerrain t = rnr_motion_road(g,&p);
    return rnr_motion_clear(g,t) && abs(t.height-c->road.height)<=10;
}

static int flame_path(const RnrGrid *g, const RnrRaceCar *c, int dx, int dy) {
    int steps = (abs(dx)+abs(dy))/4+1;
    for (int n=1; n<=steps; ++n)
        if (!rnr_flame_clear(g,c,dx*n/steps,dy*n/steps)) return 0;
    return 1;
}

static int flame_reaches(const RnrGrid *g, const RnrRaceCar *c, int x, int y, int z) {
    int dx = x-whole(c->vehicle.x), dy = 2*(y-whole(c->vehicle.y));
    if (abs(dx)>RNR_FIRE_REACH || abs(dy)>RNR_FIRE_REACH ||
        dx*dx+dy*dy>RNR_FIRE_REACH*RNR_FIRE_REACH || abs(z-c->road.height)>10) return 0;
    unsigned h = c->vehicle.heading >> 1;
    int ux = rnr_vehicle_sine(h+4), uy = -rnr_vehicle_sine(h);
    int along = ux*dx + uy*dy, across = abs(ux*dy - uy*dx);
    /* 45 degrees, with a small contact margin for the target body. */
    return along >= 5*256 && across <= 4*256 + along*106/256 && flame_path(g,c,dx,dy);
}

static int flame_target(const RnrGrid *g, const RnrRaceCar *c, const RnrRaceCar *other) {
    return active(other) && !other->air && !other->invincible &&
        flame_reaches(g,c,whole(other->vehicle.x),whole(other->vehicle.y),other->road.height);
}

static void scorch(RnrRace *r, const RnrGrid *g, RnrRaceEvents *e, unsigned i, unsigned owner) {
    RnrRaceCar *c = &r->cars[i];
    if (!active(c) || c->invincible || c->air || !g->damage[RNR_INFERNO]) return;
    if (!c->heat_delay) {
        strike(r,g,e,i,g->damage[RNR_INFERNO],owner,BULLET);
        if (!c->hp) return;
        if (!c->burn) e->ignite |= 1u << i;
        c->burn_owner = (uint8_t)owner;
        c->heat_delay = 4;
    }
    c->burn = RNR_BURN_TICKS+1; /* current contact tick plus two seconds */
}

/* Original oil uses the otherwise unused taken states. A dropped slick
   keeps its igniter in the spare nibble beside its four oil-hit bits.
   Neither costs an object slot or ever expires during this race. */
static void oil_fire(RnrRace *r, const RnrGrid *g, RnrRaceEvents *e, unsigned col,
                     unsigned row, uint8_t *state, int dropped) {
    unsigned owner = dropped ? *state >> 4 : *state >= 2 ? *state-1 : 0;
    int x = (int)col*4+4-240, y = (int)row*8+4-256-g->pickup_offset;
    for (unsigned i=0; !owner && i<4; ++i) {
        const RnrRaceCar *c = &r->cars[i];
        if (c->flaming && flame_reaches(g,c,x,y+c->road.height,c->road.height)) {
            owner = i+1;
            *state = (uint8_t)(dropped ? (*state & 15) | (owner<<4) : owner+1);
        }
    }
    if (!owner || owner>4) return;
    for (unsigned i=0; i<4; ++i) {
        RnrRaceCar *c = &r->cars[i];
        if (active(c) && !c->air && contact(item_x(c),item_y(g,c),col,row)<5)
            scorch(r,g,e,i,owner-1);
    }
    /* A stick planted on a burning patch goes off immediately. */
    for (unsigned k=0; k<RNR_OBJECT_SLOTS; ++k) {
        RnrRaceObject *o = &r->objects[k];
        if (o->kind == RNR_DYNAMITE_STICK && abs(whole(o->x)-8-x)<=6 &&
            abs(whole(o->y)-12-o->z-y)<=5) detonate(r,g,o,e);
    }
}

static void fire_tick(RnrRace *r, const RnrGrid *g, RnrRaceEvents *e) {
    /* Evaluate after all four actions, including same-tick Jet escapes,
       fresh oil and newly planted dynamite. The planter owns the blast. */
    for (unsigned i=0; i<4; ++i) {
        const RnrRaceCar *c = &r->cars[i];
        if (!c->flaming) continue;
        for (unsigned j=0; j<4; ++j)
            if (j!=i && flame_target(g,c,&r->cars[j])) scorch(r,g,e,j,i);
        for (unsigned k=0; k<RNR_OBJECT_SLOTS; ++k) {
            RnrRaceObject *o = &r->objects[k];
            if (o->kind == RNR_DYNAMITE_STICK &&
                flame_reaches(g,c,whole(o->x)-8,whole(o->y)-12,o->z)) detonate(r,g,o,e);
        }
    }
    for (unsigned j=0; j<g->item_count; ++j) {
        const RnrRaceItem *p = &g->items[j];
        if (p->tile == RNR_TILE_OIL && (e->flame || r->taken[j]>=2))
            oil_fire(r,g,e,p->col,p->row,&r->taken[j],0);
    }
    for (unsigned j=0; j<DROP_COUNT; ++j) {
        RnrRaceDrop *p = &r->drops[j];
        if (p->tile == RNR_TILE_OIL && (e->flame || p->oil_hits>=16))
            oil_fire(r,g,e,p->col,p->row,&p->oil_hits,1);
    }
    for (unsigned i=0; i<4; ++i) {
        RnrRaceCar *c = &r->cars[i];
        if (!c->burn) continue;
        if (!active(c)) { c->burn = c->burn_owner = 0; continue; }
        if (--c->burn != RNR_BURN_TICKS && c->burn % 20 == 0) strike(r,g,e,i,1,c->burn_owner,BULLET);
        if (!c->burn) c->burn_owner = 0;
    }
}

static void update(RnrRace *r, const RnrGrid *g, RnrRaceObject *o, RnrRaceEvents *e) {
    if (!o->kind) return;
    if (o->life) --o->life;
    if (o->kind == RNR_DYNAMITE_STICK) {
        if (!o->life) {
            detonate(r,g,o,e);
            return;
        }
        ++o->phase;
        /* All peers hear the same warning, independent of which camera
           is local. Check range again on each tick of the fuse. */
        if (o->owner < 4 && (o->life == 20 || o->life == 10 || o->life == 5 || o->life == 2)) {
            for (unsigned i = 0; i < r->humans; ++i) {
                const RnrRaceCar *c = &r->cars[i];
                if (active(c) && near_stick(&c->vehicle,o,2*RNR_BLAST_RADIUS)) {
                    e->fuse |= 1u << o->owner;
                    break;
                }
            }
        }
        return;
    }
    RnrObjectClock clock = rnr_object_clock(o->life);
    if (!projectile(o->kind)) {
        if (clock.expired) memset(o,0,sizeof(*o));
        else effects(r,o,g);
        return;
    }
    if (o->kind == SUNDOG && (o->phase || clock.expired)) {
        if (!o->phase) {
            o->life = 49;
            o->phase = 1;
        }
        o->target = (uint8_t)target(r,o);
        if (o->target == RNR_HIT_NO_TARGET) {
            flash(o,1);
            return;
        }
        RnrObjectCar c = body(&r->cars[o->target]);
        RnrObjectPoint p = point(o);
        o->vx = (int16_t)rnr_object_track(p.x,c.x,(uint16_t)o->vx,0);
        o->vy = (int16_t)rnr_object_track(p.y,c.y,(uint16_t)o->vy,1);
    }
    if (!o->life) {
        if (o->kind == RNR_TRACER) memset(o,0,sizeof *o);
        else flash(o,1);
        return;
    }
    if (o->kind == ROGUE) smoke(r,o->x,o->y,o->z,NULL);
    if (o->kind == SCATTER) {
        if (clock.clear_owner) o->owner = NO_OWNER;
        if (clock.split && !o->phase) split(r,o);
    }
    o->x = coordinate(o->x,o->vx);
    o->y = coordinate(o->y,o->vy);
    RnrVehicle pos = {.x=o->x,.y=o->y};
    uint8_t floor = rnr_motion_road(g,&pos).height;
    /* Tracers fired during a jump stay near the firing height. */
    uint16_t margin = o->kind == RNR_TRACER ? 2 : o->kind == SCATTER ? 6 : 11;
    o->z = (int16_t)rnr_object_clearance((uint16_t)o->z,floor,margin).height;
    for (unsigned i = 0; i < 4; ++i) {
        RnrObjectCar c = body(&r->cars[i]);
        if (rnr_object_eligible(i,o->owner,c.hp,c.laps) != RNR_HIT_OVERLAP) continue;
        if (rnr_object_overlap(c,point(o),RNR_HIT_NORMAL) != RNR_HIT_OVERLAP) continue;
        if (o->kind == RNR_TRACER) {
            strike(r,g,e,i,g->damage[RNR_MINIGUN],o->owner,BULLET);
            o->kind = RNR_SPARK;
            o->tile = RNR_SPARK_TILE;
            o->life = 2;
        } else {
            strike(r,g,e,i,g->damage[o->kind],o->owner,PROJECTILE);
            flash(o,0);
        }
        break;
    }
}


static RnrRivalCar rival(const RnrRaceCar *c) {
    uint8_t heading;
    switch (c->next - c->road.cell) {
    case -1: heading = 12; break;
    case 1: heading = 28; break;
    case -8: heading = 4; break;
    case 8: heading = 20; break;
    default: heading = c->vehicle.heading;
    }
    return (RnrRivalCar){
        .hp=active(c) ? c->hp : 0,.laps=c->laps,.tile=c->road.tile,
        .cell=c->road.cell,.next=c->next,.u=c->road.u,.v=c->road.v,
        /* The rival gate calls this field cooldown, but it reads the
           previous live placing. Only the leader is a forward target. */
        .route=heading,.heading=c->vehicle.heading,.cooldown=c->rank
    };
}

/* Only look a few ticks ahead. This is a warning, not a guaranteed dodge:
   a homing object may turn and another car can still get in the way. */
static int imminent(const RnrRace *r, unsigned i) {
    const RnrRaceCar *c = &r->cars[i];
    if (c->invincible) return 0;
    for (unsigned k = 0; k < RNR_OBJECT_SLOTS; ++k) {
        const RnrRaceObject *candidate = &r->objects[k];
        if (!projectile(candidate->kind) || candidate->owner == i) continue;
        RnrRaceObject o = *candidate;
        RnrVehicle v = c->vehicle;
        RnrObjectCar projected = body(c);
        for (unsigned n = 1; n <= 4 && n < o.life; ++n) {
            rnr_vehicle_integrate(&v);
            o.x = coordinate(o.x,o.vx);
            o.y = coordinate(o.y,o.vy);
            projected.x = (uint16_t)whole(v.x);
            projected.y = (uint16_t)whole(v.y);
            if (rnr_object_overlap(projected,point(&o),RNR_HIT_NORMAL) == RNR_HIT_OVERLAP)
                return 1;
        }
    }
    return 0;
}

/* Avoid firing across lanes or point-blank into a pack. Allow room
   to steer around a wreck and save stock while a rival is protected. */
static int clear_lane(const RnrRaceCar *c, const RnrRaceCar *other) {
    int step = c->next - c->road.cell;
    if (other->air || other->invincible || other->next-other->road.cell != step ||
        (other->road.cell != c->road.cell && other->road.cell != c->next)) return 0;
    int du = other->road.u - c->road.u, dv = other->road.v - c->road.v;
    int horizontal = step == 1 || step == -1;
    int gap = (horizontal ? du : dv)*(step > 0 ? 1 : -1) + (other->road.cell == c->next ? 192 : 0);
    int lateral = horizontal ? dv : du;
    return gap >= 48 && lateral >= -36 && lateral <= 36;
}

/* A following car on an adjacent path can appear close laterally.
   Check the actual headway before using a rear weapon. */
static int following(const RnrRaceCar *c, const RnrRaceCar *other) {
    int step = c->next - c->road.cell;
    if (other->air || other->invincible || other->next-other->road.cell != step ||
        (other->road.cell != c->road.cell && other->next != c->road.cell)) return 0;
    int horizontal = step == 1 || step == -1;
    int distance = horizontal ? c->road.u - other->road.u : c->road.v - other->road.v;
    int gap = distance*(step > 0 ? 1 : -1) + (other->next == c->road.cell ? 192 : 0);
    return gap >= 24 && gap <= 96;
}

/* Computer drivers draw from the race's own rollback-stored stream.
   A failed attempt cannot consume stock or create a cooldown. */
static uint16_t automatic(RnrRace *r, const RnrGrid *g, unsigned i) {
    RnrRaceCar *c = &r->cars[i];
    /* Prefer the first stocked weapon in each direction. Roll only once
       per opportunity, keeping the stock loadouts' random stream intact. */
    uint16_t use[ACTION_COUNT] = {0};
    for (unsigned s = 0; s < 3; ++s) {
        unsigned gear = g->cars[i].equipment[s];
        if (gear >= RNR_EQUIPMENT_COUNT || !c->charges[s]) continue;
        if (!use[actions[gear]]) use[actions[gear]] = buttons[s];
    }
    RnrRivalCar a = rival(c);
    a.mode = !!use[JET_JUMP];
    if (g->refined && use[JET_JUMP] && !c->air && !c->boost && c->vehicle.speed >= 18 &&
        rnr_motion_jump_clear(r,g,i,imminent(r,i))) return use[JET_JUMP];
    if (use[FLAME] && !c->air && !c->item_delay) {
        for (unsigned j=0; j<4; ++j)
            if (j != i && flame_target(g,c,&r->cars[j])) return use[FLAME];
    }
    if (use[GRAPPLE] && !c->item_delay && rnr_hook_aim(r,g,i) &&
        rnr_rival_roll(RNR_RIVAL_FORWARD,(uint8_t)rnr_race_random(r))) return use[GRAPPLE];
    if (use[FORWARD_SHOT] || use[REAR_SHOT] || (!g->refined && use[JET_JUMP])) {
        for (unsigned j = 0; j < 4; ++j) {
            if (i == j) continue;
            RnrRivalPlan p = rnr_rival_plan(a,rival(&r->cars[j]));
            if (p.gate == RNR_RIVAL_FORWARD && use[FORWARD_SHOT] && !c->item_delay &&
                (!g->refined || clear_lane(c,&r->cars[j])) &&
                (c->gun_burst || rnr_rival_roll(p.gate,(uint8_t)rnr_race_random(r)))) return use[FORWARD_SHOT];
            if (p.gate == RNR_RIVAL_NEAR && use[REAR_SHOT] && !c->rear_delay &&
                (!g->refined || (!c->air && !c->shield && c->vehicle.speed >= 16 &&
                                 following(c,&r->cars[j]))) &&
                rnr_rival_roll(p.gate,(uint8_t)rnr_race_random(r))) return use[REAR_SHOT];
            if (!g->refined && use[JET_JUMP] && !c->air && !c->boost &&
                (p.gate == RNR_RIVAL_FALLBACK || p.gate == RNR_RIVAL_FORWARD) &&
                rnr_rival_roll(RNR_RIVAL_FALLBACK,(uint8_t)rnr_race_random(r))) return use[JET_JUMP];
        }
    }
    if (c->air || c->boost || !use[SPEED_BOOST] || !rnr_boost_tile(a.tile) ||
        a.next >= 64 || c->vehicle.speed < 18 || !rnr_rival_aligned(a.heading)) return 0;
    unsigned far = rnr_boost_cell(a.cell,a.next);
    if (far >= 64 || !rnr_boost_tile(g->grid[16*a.next]) || !rnr_boost_tile(g->grid[16*far])) return 0;
    return rnr_rival_roll(RNR_RIVAL_BOOST,(uint8_t)rnr_race_random(r)) ? use[SPEED_BOOST] : 0;
}

static void exhaust(RnrRace *r, const RnrRaceCar *c) {
    const RnrVehicle *v = &c->vehicle;
    for (unsigned side = 0; side < 2; ++side) {
        RnrRaceObject *o = allocate(r,1);
        if (!o) return;
        o->kind = TRAIL;
        o->x = v->x + (8 + (side ? -2 : 2))*256 - v->vx*64;
        o->y = v->y + (14 + (side ? -1 : 1))*256 - v->vy*32;
        o->z = (int16_t)((c->height >> 8)+1);
        o->life = 2;
        o->tile = (uint8_t)(side ? 204 : 206);
        o->attr = 0x3a;
    }
}

static void action(RnrRace *r, const RnrGrid *g, unsigned i, uint16_t pad, RnrRaceEvents *e) {
    RnrRaceCar *c = &r->cars[i];
    const uint8_t *gear = g->cars[i].equipment;
    uint16_t edge = i < r->humans ? (uint16_t)((pad & ~c->last_pad) | r->pressed[i])
                                  : automatic(r,g,i);
    unsigned nitro = 3, jets = 3;
    for (unsigned s = 0; s < 3; ++s) {
        unsigned id = gear[s];
        /* A tap shorter than the world step is latched in edge. Only
           sustained human inputs repeat. Bots recheck aim on each shot. */
        uint16_t trigger = edge;
        if (i < r->humans) {
            if (id == OIL) trigger = pad;
            if (id == RNR_MINIGUN || id == RNR_INFERNO) trigger |= pad;
        }
        if (!(trigger & buttons[s]) || !c->charges[s] || id >= RNR_EQUIPMENT_COUNT) continue;
        if (id == RNR_INFERNO) {
            if (c->air || c->item_delay) continue;
            c->flaming = 1;
            e->flame |= 1u << i;
            --c->charges[s];
            continue;
        }
        if (id == RNR_GRAPPLE) {
            if (c->item_delay || !rnr_hook_ready(r,i)) continue;
            RnrRaceObject *o = allocate(r,0);
            if (!o) continue;
            rnr_hook_launch(o,c,i);
            c->item_delay = 8;
            e->hook |= 1u << i;
        } else if (actions[id] == FORWARD_SHOT) {
            if (c->item_delay || !launch(r,i,id)) continue;
            if (id == RNR_MINIGUN) {
                /* 20 physics steps per second. Three rounds every ten
                   steps, without rounding all six delays the same way. */
                c->gun_phase = (uint8_t)((c->gun_phase+1)%3);
                c->item_delay = c->gun_phase ? 3 : 4;
                if (i >= r->humans && c->charges[s] > 1)
                    c->gun_burst = c->gun_burst ? (uint8_t)(c->gun_burst-1) : 2;
                else c->gun_burst = 0;
                e->minigun |= 1u << i;
            } else c->item_delay = id == ROGUE ? 5 : 4;
            e->forward |= 1u << i;
        } else if (actions[id] == REAR_SHOT) {
            if (c->rear_delay || !(id == SCATTER ? launch(r,i,id) : place_drop(r,g,i,id))) continue;
            c->rear_delay = id == OIL ? OIL_DELAY : 4;
            e->rear |= 1u << i;
            if (id == OIL) e->oil |= 1u << i;
        } else {
            /* Taps on adjacent frames can reach the same physics update.
               Resolve both after ground weapons, regardless of slot order. */
            if (id == JETS) jets = s;
            else nitro = s;
            continue;
        }
        --c->charges[s];
        e->fire |= 1u << i;
    }
    /* Losing the firing lane cancels the remainder of an AI burst. */
    if (!c->item_delay || i < r->humans) c->gun_burst = 0;
    /* Only Jets need ground contact. A fresh Nitro press can start
       thrust anywhere in the jump, without relaunching the car. */
    if (nitro < 3 && !c->boost) {
        --c->charges[nitro];
        c->boost = BOOST_TIME;
        e->boost |= 1u << i;
    }
    if (jets < 3 && !c->air) {
        if (c->flaming) { /* Jets cancel spray before spending fuel. */
            c->flaming = 0;
            e->flame &= ~(1u<<i);
            for (unsigned s=0; s<3; ++s) if (gear[s] == RNR_INFERNO) ++c->charges[s];
        }
        --c->charges[jets];
        rnr_motion_jet(c);
        if (i < r->humans && rnr_wheeled(g,i)) {
            /* Jet shortcut credit may expire before touchdown. Track
               the physical flight separately, including after a hook. */
            c->vehicle.jet_flight = 1;
            c->vehicle.slide = 0;
            c->vehicle.burst = 0;
            c->height += g->suspension[i]*3u*256u;
        }
        rnr_hook_jet(r,i);
        e->jump |= 1u << i;
    }
    if (i < r->humans && rnr_wheeled(g,i)) {
        RnrVehicle *v = &c->vehicle;
        if ((e->land & (1u<<i)) && !((e->crash | e->hit | e->spin | e->warp) & (1u<<i)) &&
            !v->slip && !c->air && !c->boost && !c->terrain_time) {
            v->burst = 5;
            e->boost |= 1u << i;
        }
        if (v->slide && !v->slip && !c->air && (abs(v->slide) == 1 || !(r->tick & 1)))
            smoke(r,v->x+8*256-v->vx*64,v->y+14*256-v->vy*32,(c->height >> 8)+1,v);
    }
    if ((c->boost && !(c->boost & 1)) || (c->vehicle.burst && (c->vehicle.burst & 1))) exhaust(r,c);
    if (c->hp <= 3 && (r->tick & 1)) {
        /* The original damage warning tests the smoke budget even at rest.
           Leave the existing moving trail and object allocation untouched. */
        unsigned used = 0;
        for (unsigned k = 0; k < RNR_OBJECT_SLOTS; ++k) used += !!r->objects[k].kind;
        if (used < RNR_EFFECT_LIMIT) e->smoke |= 1u << i;
        if (c->vehicle.vx || c->vehicle.vy)
            smoke(r,c->vehicle.x+8*256,c->vehicle.y+15*256,(c->height >> 8)+1,&c->vehicle);
    }
}

void rnr_events_tick(RnrRace *r, const RnrGrid *g, const uint16_t pads[4], RnrRaceEvents *e) {
    /* Never advance a new effect or scatter child a second time just
       because it happened to be allocated in a later slot. */
    uint32_t present = 0;
    for (unsigned k = 0; k < RNR_OBJECT_SLOTS; ++k)
        if (r->objects[k].kind) present |= 1u << k;
    for (unsigned i = 0; i < 4; ++i) {
        RnrRaceCar *c = &r->cars[i];
        c->flaming = 0;
        if (c->heat_delay) --c->heat_delay;
        if (c->pickup_time && !--c->pickup_time) c->pickup = 0;
        if (!c->laps) {
            if (c->fall || c->wreck) recover(r,g,i,e);
            continue;
        }
        if (c->damage_delay) --c->damage_delay;
        if (c->item_delay) --c->item_delay;
        if (c->rear_delay) --c->rear_delay;
        if (c->invincible) --c->invincible;
        if (c->shield) --c->shield;
        if (c->boost) --c->boost;
        if (!active(c)) {
            recover(r,g,i,e);
            continue;
        }
        surface(r,g,i,e);
        if (active(c)) pickup(r,g,i,e);
    }
    for (unsigned k = 0; k < RNR_OBJECT_SLOTS; ++k)
        if ((present & (1u << k)) && r->objects[k].kind != RNR_HOOK)
            update(r,g,&r->objects[k],e);
    /* Resolve hits and wrecks before deciding which cars a hook can catch. */
    for (unsigned k = 0; k < RNR_OBJECT_SLOTS; ++k)
        if (r->objects[k].kind == RNR_HOOK) rnr_hook_tick(r,g,&r->objects[k],e);
    for (unsigned i = 0; i < 4; ++i)
        if (active(&r->cars[i])) action(r,g,i,pads[i],e);
    fire_tick(r,g,e);
}
