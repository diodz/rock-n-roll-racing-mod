#ifndef RNR_RACE_H
#define RNR_RACE_H

#include "rnr_vehicle.h"
#include "rnr_terrain.h"
#include "rnr_object_life.h"
#include "rnr_equipment.h"

enum { RNR_GRID_ITEMS=300, RNR_GRID_SEATS=4, RNR_GRID_MARKERS=16 };
enum { RNR_DAMAGE_COUNT = RNR_EQUIPMENT_COUNT };
enum { RACE_GAS=0x8000, RACE_Y=0x4000, RACE_SELECT=0x2000, RACE_START=0x1000,
       RACE_UP=0x800, RACE_DOWN=0x400, RACE_LEFT=0x200, RACE_RIGHT=0x100,
       RACE_A=0x80, RACE_X=0x40, RACE_L=0x20, RACE_R=0x10 };

/* Course and driver data are immutable for the duration of a race. */
typedef struct {
    RnrVehicle vehicle;
    RnrHandling handling;
    uint8_t hp, mass, model, armor, shocks, ability, profile, equipment[3], charges[3];
} RnrGridCar;
typedef struct {
    int16_t x,y; /* whole world coordinates at center of item */
    uint16_t tile; /* RNR_TILE_* */
    uint16_t col, row; /* map tile address for drawing */
} RnrRaceItem;
typedef struct {
    uint8_t grid[64*16], exits[64], markers[16], selectors[20];
    uint8_t track, planet, laps, gravity, difficulty, jet_skips;
    uint8_t start, swap[20], mirror_x[20], mirror_y[20], reflect[8][32];
    uint8_t direction[16][16], attenuation[16][16], factors[5];
    int8_t rebound_x[16], rebound_y[16], slope_x[2][16], slope_y[2][16], speed_adjust[4], drag;
    int16_t pickup_offset;
    uint16_t item_count, speed_percent;
    uint32_t seed;
    RnrRaceItem items[RNR_GRID_ITEMS];
    /* One bit per map tile where the road cannot accept an oil slick. */
    uint8_t oil_blocked[114][384/8];
    RnrGridCar cars[4];
    uint8_t refined; /* Preserve the original AI and finish for older journals. */
    uint8_t damage[RNR_DAMAGE_COUNT]; /* Half HP per hit, indexed by equipment. */
    uint8_t wheel_skills, suspension[4];
    uint8_t legacy_grapple; /* Only while replaying pre-overtake Family inputs. */
} RnrGrid;

static inline int rnr_wheeled(const RnrGrid *g, unsigned i) {
    return g->wheel_skills && g->cars[i].model >= 2;
}

typedef struct {
    RnrVehicle vehicle;
    RnrTerrain road;
    /* Former alignment gap. Keep all existing rollback offsets intact. */
    uint8_t half_hit, gun_phase, gun_burst;
    int32_t safe_x,safe_y;
    uint32_t bonus;
    uint16_t height, pickup, last_pad, wrong_way, stalled;
    uint8_t hp, laps, cursor, credit, elapsed, rank, place, previous, next;
    uint8_t air, vz, cooldown, boost, jet, fall, wreck, returning, charges[3]; /* live uses, including individual rounds */
    uint8_t safe_cell, safe_heading, pickup_time, tow, damage_delay, item_delay, rear_delay, invincible, shield, oil, terrain_time, terrain_direction, lap_bonus, reverse, coast, power;
    /* Former tail padding. Fire contact is rate limited across overlapping
       streams and pools. Only the last actual hit owns the afterburn. */
    uint8_t burn;
    uint8_t burn_owner:2, heat_delay:3, flaming:1, fire_reserved:2;
} RnrRaceCar;
_Static_assert(sizeof(RnrRaceCar)==92,"Keep car checkpoint offsets stable");
enum { RNR_TRACER = 12, RNR_SPARK = 13, RNR_TRACER_LIFE = 12,
       RNR_TRACER_TILE = 252, RNR_SPARK_TILE = 253 };
enum { RNR_DYNAMITE_STICK = 14, RNR_DYNAMITE_BLAST = 15,
       RNR_DYNAMITE_TILE = 250, RNR_BLAST_TILE = 251,
       RNR_FUSE_TICKS = 40, RNR_BLAST_TICKS = 6, RNR_BLAST_RADIUS = 40 };
enum { RNR_HOOK = 16, RNR_HOOK_TILE = 249, RNR_HOOK_BREAK = 16 };
typedef struct {
    int32_t x,y;
    /* After a hook latches it no longer needs projectile velocity. Keep
       the winch state in its own slot for rollback and split-screen. */
    union { int16_t vx, jet_dx; };
    union { int16_t vy, jet_dy; };
    int16_t z;
    union { int16_t vz, scraping; };
    uint16_t life;
    uint8_t kind,owner,target,tile,attr,size,phase;
} RnrRaceObject;
/* Low four bits record oil hits. High nibble holds igniter seat + 1. */
typedef struct { uint16_t col,row,tile; uint8_t cell,u,v,oil_hits; } RnrRaceDrop;
_Static_assert(sizeof(RnrRaceDrop) == 10, "Keep rollback drop slots byte-compatible");
enum { RACE_GRID, RACE_GREEN, RACE_FINISH, RACE_PODIUM };
typedef struct {
    RnrRaceCar cars[4];
    RnrRaceObject objects[RNR_OBJECT_SLOTS];
    RnrRaceDrop drops[64];
    uint16_t held[4], pressed[4];
    uint8_t taken[RNR_GRID_ITEMS]; /* 1 consumed, 2..5 burning oil (seat + 2) */
    uint32_t tick, random;
    uint16_t countdown;
    uint8_t phase, humans, retired, paused, pause_choice, finished;
} RnrRace;
typedef struct {
    uint8_t hit, wreck, pickup, fire, boost, jump, lap, finish, return_car, crash;
    uint8_t knockout; /* Human drivers who earned an attack bonus this tick. */
    /* Keep the shared fire sound separate from the announcer's triggers. */
    uint8_t forward, oil, warp, spin, mine, hammered, reverse_gate, smoke, skid, minigun, rear;
    uint8_t detonate; /* Owners of exploding sticks, even when nobody was hit. */
    uint8_t fuse; /* Owners of sticks ticking near an active human. */
    uint8_t hook, latch, snap; /* Separate sounds, no burst commentary. */
    uint8_t flame, ignite; /* active nozzles and newly lit drivers */
    uint8_t land; /* Candidate clean jet landings, before hazards. */
} RnrRaceEvents; /* car masks, consumed once at the end of this tick */

uint32_t rnr_race_random(RnrRace *race);
int rnr_race_begin(RnrRace *race,const RnrGrid *grid,unsigned humans);
void rnr_race_tick(RnrRace *race,const RnrGrid *grid,const uint16_t pads[4],RnrRaceEvents *events);

#endif
