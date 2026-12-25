/* One-way adapter from the browser's course, garage and art loaders.
   Neither the physics clock nor a race snapshot needs the machine. */
#include "rnr_grid10.h"
#include "rnr_events10.h"
#include "rnr_fleet.h"
#include "rnr_inventory.h"
#include "rnr_flow.h"
#include "rnr_library.h"
#include "rnr_pickup.h"
#include "rnr_roster.h"
#include <string.h>

static uint8_t weapon_damage[RNR_DAMAGE_COUNT];

int rnr_grid_damage(const uint8_t *data, size_t size) {
    return rnr_damage_table(weapon_damage,data,size);
}

static unsigned word(const uint8_t *p) {
    return p[0] | (unsigned)p[1] << 8;
}

/* The road and wall tables are immutable data in the verified library.
   Orientations are indexed by tile minus four. The nineteenth entry
   describes the last drivable shape. Empty space needs no transform. */
static void handling_tables(RnrGrid *g, const uint8_t *store) {
    memcpy(g->selectors, RNR_TABLE(store,0x1d80), sizeof g->selectors);
    memcpy(g->swap, RNR_TABLE(store,0x2574), 19);
    memcpy(g->mirror_x, RNR_TABLE(store,0x2587), 19);
    memcpy(g->mirror_y, RNR_TABLE(store,0x259a), 19);
    memcpy(g->reflect, RNR_TABLE(store,0x2c27), sizeof g->reflect);
    memcpy(g->direction, RNR_TABLE(store,0x2d27), sizeof g->direction);
    memcpy(g->attenuation, RNR_TABLE(store,0x2e27), sizeof g->attenuation);
    memcpy(g->factors, RNR_TABLE(store,0x2f27), sizeof g->factors);
    memcpy(g->rebound_x, RNR_TABLE(store,0x2f2c), sizeof g->rebound_x);
    memcpy(g->rebound_y, RNR_TABLE(store,0x2f3c), sizeof g->rebound_y);
    memcpy(g->speed_adjust, RNR_TABLE(store,0x213e), sizeof g->speed_adjust);
    for (unsigned i = 0; i < 2; ++i) {
        memcpy(g->slope_x[i], RNR_TABLE(store,0x101e + 32*i), sizeof g->slope_x[i]);
        memcpy(g->slope_y[i], RNR_TABLE(store,0x102e + 32*i), sizeof g->slope_y[i]);
    }
    g->drag = (int8_t)*RNR_TABLE(store,0x2146 + g->planet);
}

/* Read the final background rather than repeating random placement.
   This includes hand-placed objects, even pairs split across strips.
   The 115th dictionary row is scratch space outside the playing field. */
static int items(RnrGrid *g, const uint8_t *r) {
    uint8_t used[RNR_GRID_ITEMS] = {0};
    g->pickup_offset = (int16_t)word(r+0xad9) + (word(r+0x32e) ? 0 : 56);
    for (unsigned y = 0; y < 114; ++y) {
        unsigned pending = 0;
        for (unsigned strip = 0; strip < 96; ++strip) {
            unsigned ref = word(r + 0x10000 + 192*y + 2*strip);
            if ((ref & 1) || ref >= 0x2800 + 2*RNR_GRID_ITEMS) return 0;
            unsigned offset = word(r + 0x15dc0 + ref);
            if (ref < 0x2800) {
                if ((offset & 7) || offset >= 0x2800) return 0;
            } else {
                /* Only a private strip may have a tile cleared. Reject
                   aliases so collecting one pair cannot erase another. */
                unsigned clone = (ref-0x2800)/2;
                if (used[clone] || offset != 0x2800 + 8*clone) return 0;
                used[clone] = 1;
            }
            const uint8_t *tiles = r + 0x189c0 + offset;
            unsigned front = word(r + 0x3500 + 192*y + 2*strip);
            if ((front & 1) || front >= 5320) return 0;
            unsigned road = word(r + 0x15dc0 + front);
            if ((road & 7) || road >= 6064) return 0;
            for (unsigned i = 0; i < 4; ++i) {
                unsigned tile = word(tiles + 2*i) & 0x23ff;
                /* $80:E328 requires plain road under both halves. An
                   existing pickup can be collected, so test it at runtime. */
                unsigned x = 4*strip+i;
                if ((word(r+0x189c0+road+2*i) & 0x3c00) != 0x0400 ||
                    ((tile & 0x2000) && tile < (0x2000 | RNR_TILE_OIL)))
                    g->oil_blocked[y][x/8] |= 1u << (x&7);
                if (tile >= (0x2000 | RNR_TILE_OIL) && ref < 0x2800) return 0;
                if (pending) {
                    if (tile != pending) return 0;
                    pending = 0;
                    continue;
                }
                if (tile < (0x2000 | RNR_TILE_OIL)) continue;
                if ((tile & 1) || g->item_count >= RNR_GRID_ITEMS) return 0;
                pending = tile+1;
                RnrRaceItem *item = &g->items[g->item_count++];
                item->tile = (uint16_t)(tile & 0x3ff);
                item->col = (uint16_t)x;
                item->row = (uint16_t)y;
                /* Invert the contact projection at the center of the
                   16 by 8 pair. Ground height is applied by the sampler. */
                item->x = (int16_t)(4*(int)x + 4 - 240);
                item->y = (int16_t)(8*(int)y + 4 - 256 - g->pickup_offset);
            }
        }
        if (pending) return 0;
    }
    return 1;
}

/* The four start orientations have different offsets from the projected
   cell origin. Lane order runs from the center slots to the outside. */
static int formation(RnrGrid *g) {
    static const int lane[4] = {0,1,-1,2};
    int start = g->start, col = start%8, row = start/8;
    int delta = g->exits[start] - start, shape = g->grid[16*start];
    int x = 96*(col-row), y = 48*(col+row);
    unsigned heading;
    if (shape == 21 && delta == -1 && col) {
        heading = 12; x += 528; y -= 256;
    } else if (shape == 21 && delta == 1 && col < 7) {
        heading = 28; x += 504; y -= 264;
    } else if (shape == 22 && delta == -8 && row) {
        heading = 4; x += 528; y -= 264;
    } else if (shape == 22 && delta == 8 && row < 7) {
        heading = 20; x += 560; y -= 272;
    } else return 0;
    for (unsigned i = 0; i < 4; ++i) {
        RnrVehicle *v = &g->cars[i].vehicle;
        v->x = 256*(x + (shape == 21 ? 16 : -16)*lane[i]);
        v->y = 256*(y - 8*lane[i]);
        v->heading = (uint8_t)heading;
    }
    return 1;
}

static int drivers(RnrGrid *g, const uint8_t *r, const RnrMods *mods, const uint8_t profiles[4]) {
    /* The garage has already applied upgrades, planet modifiers, hero
       bonuses and Fleet overrides. Copy each effective stat exactly once. */
    for (unsigned i = 0; i < 4; ++i) {
        RnrGridCar *car = &g->cars[i];
        if (profiles[i] > 9 || r[0xef1+i] != g->laps || !r[0xedf+i] ||
            !rnr_model_valid(r[0xdf2+i]) || r[0xdfe + i] > 3) return 0;
        car->profile = profiles[i];
        car->model = r[0xdf2+i];
        car->armor = r[0xdfe + i];
        car->hp = r[0xedf+i];
        car->mass = r[0xef9+i];
        car->shocks = r[0xeed+i];
        unsigned hero = r[0x29c+i];
        if (!r[0x31c] && hero >= RNR_ROSTER && hero < rnr_roster_size(mods)) {
            const uint8_t *d = mods->assets->custom[hero-RNR_ROSTER];
            if (!d) return 0;
            car->ability = (uint8_t)rnr_driver_ability(d);
        }
        car->handling.base_speed = r[0xee5+i];
        car->handling.limit = rnr_vehicle_limit(car->handling.base_speed,0,g->speed_percent);
        car->handling.acceleration = r[0xee9+i];
        car->handling.grip = r[0xed7+i];
        car->handling.damping = r[0xedb+i];
        car->handling.drag = g->drag;
        car->handling.road_level = g->gravity;
        for (unsigned slot = 0; slot < 3; ++slot) {
            unsigned type = rnr_equip_decode(slot,r[0xe33 + 4*slot + i]);
            if (type >= RNR_EQUIPMENT_COUNT) return 0;
            car->equipment[slot] = (uint8_t)type;
            car->charges[slot] = r[0xe91 + 4*rnr_stock_index(r,i,type) + i];
            /* A newly occupied extra seat on Rookie gets the same
               initial uses as a player with no equipment upgrades. */
            if (!r[0x31c] && i >= 2 && i < mods->seats && !r[0xe6f + 4*rnr_stock_index(r,i,type) + i] && !car->charges[slot])
                car->charges[slot] = type == 2 ? 2 : 1;
        }
        if (!rnr_equip_valid(car->equipment)) return 0;
    }
    return 1;
}

int rnr_grid_eligible(const uint8_t *r) {
    if (!r || r[0x328] != 1 || r[0x355] == 0x20 || r[0xe25] ||
        (r[0xbff] == 2 && r[0xe26])) return 0;
    if (rnr_flow_demo(r))
        return r[0xf0e] == 3 && r[0xbff] == 1 && !r[0x31c] && !r[0x255] && !r[0x33b];
    if (!r[0x31c]) return rnr_roster_career(r);
    /* A Versus round can have one human and three CPU opponents.
       Never take over title-screen demos or recorded inputs. */
    return r[0x31c] == 1 && !r[0x255] && !r[0xf0e] && !r[0x33b] &&
           (r[0xbff] == 1 || r[0xbff] == 2);
}

int rnr_grid_import(RnrGrid *grid, const JSV10_2Machine *m, const RnrMods *mods,
                    const uint8_t profiles[4]) {
    if (!grid || !m || !mods || !profiles || !m->rom || m->rom_size != JSV10_2_ROM_SIZE)
        return 0;
    const uint8_t *r = m->wram;
    if (!rnr_grid_eligible(r) || !r[0xbef] || r[0xbeb] ||
        r[0x299] >= RNR_PLANETS || r[0x336] >= 3 || r[0x1f42] >= 64 ||
        !r[0x1f40] || r[0x1f40] > 9 || !r[0x13bf]) return 0;
    RnrGrid g;
    memset(&g,0,sizeof g);
    memcpy(g.damage,weapon_damage,sizeof g.damage);
    g.track = r[0x13bf];
    g.start = r[0x1f42];
    g.laps = r[0x1f40];
    g.gravity = r[0x1f41];
    g.planet = r[0x299];
    int career = !r[0x31c] && !rnr_flow_demo(r);
    if (career && mods->circuit == RNR_SERIES_MODE) {
        const RnrRound *round = rnr_series_race(mods->series_round);
        if (!mods->series_busy || !round || round->track != g.track) return 0;
        g.planet = (uint8_t)rnr_series_planet(round->world,g.planet);
    }
    g.difficulty = r[0x336];
    g.speed_percent = career && mods->speed_percent ? mods->speed_percent : 100;
    g.wheel_skills = career && rnr_wheel_skills_active(r);
    for (unsigned i=0; i<4; ++i) g.suspension[i] = r[0xe02+i] & 3;
    g.jet_skips = career ? mods->jet_skips : 0;
    memcpy(g.grid, r+0x1b00, sizeof g.grid);
    memcpy(g.exits, r+0xa99, sizeof g.exits);
    memcpy(g.markers, r+0xdb5, sizeof g.markers);
    unsigned count = 0;
    while (count < RNR_GRID_MARKERS && g.markers[count] < 64) ++count;
    if (!count || count == RNR_GRID_MARKERS || g.markers[count] != 255) return 0;
    memset(g.markers+count,255,sizeof g.markers-count);
    /* Fold the course loader's ten-byte random state into a private race
       seed. No random decisions depend on processor timing after entry. */
    g.seed = 2166136261u;
    for (unsigned i = 0; i < 10; ++i)
        g.seed = (g.seed ^ r[0x1f45+i])*16777619u;
    if (!g.seed) g.seed = 1;
    handling_tables(&g,m->rom);
    if (!formation(&g) || !drivers(&g,r,mods,profiles) || !items(&g,r)) return 0;
#ifdef RNR_PHYSICS_CHECK
    /* Only the compatibility loader places a separate copy of the
       starting positions. Validate the contact sampler on both paths. */
    if (!rnr_flow_active(r)) for (unsigned i = 0; i < 4; ++i) {
        const RnrVehicle *v = &g.cars[i].vehicle;
        if (v->x != 256*(int16_t)word(r+0xdd+3*i) || v->y != 256*(int16_t)word(r+0xef+3*i) ||
            v->heading != r[0xc7a+i]) return 0;
    }
    for (unsigned i = 0; i < g.item_count; ++i) {
        const RnrRaceItem *p = &g.items[i];
        uint16_t x = rnr_pickup_x(p->x), y = rnr_pickup_y(p->y,g.pickup_offset,0,0,1);
        if (x != p->col+1u || y != p->row || rnr_pickup_contact(r,x,y,0) != 1 ||
            rnr_pickup_contact(r,x-1,y,0) != 1) return 0;
    }
#endif
    memcpy(grid,&g,sizeof g);
    return 1;
}
