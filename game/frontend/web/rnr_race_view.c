/* The existing camera consumes a tile map, a pose sheet and sprite
   descriptors. Project one race snapshot into that format. There is no
   projected state to carry into a prediction or a corrected frame. */
#include "rnr_race_view.h"
#include "rnr_fleet.h"
#include "rnr_inventory.h"
#include "rnr_library.h"
#include "rnr_damage.h"
#include "rnr_respawn.h"
#include <string.h>

static unsigned word(const uint8_t *p) {
    return p[0] | (unsigned)p[1] << 8;
}

static void put_word(uint8_t *p, unsigned value) {
    p[0] = (uint8_t)value;
    p[1] = (uint8_t)(value >> 8);
}

static void position(uint8_t *p, int32_t value) {
    p[0] = (uint8_t)value;
    put_word(p+1,(uint32_t)value >> 8);
}

static void cycle(uint16_t *colors, unsigned n, unsigned phase, int reverse) {
    uint16_t original[8];
    phase %= n;
    if (!phase) return;
    memcpy(original,colors,n*sizeof *colors);
    for (unsigned i = 0; i < n; ++i)
        colors[i] = original[(i + (reverse ? n-phase : phase)) % n];
}

/* Beacons and moving scenery share a palette update four display
   frames after grid entry, then repeat at different intervals. Rebuild
   from the original palette even after skipped frames and rewinds. */
static void scenery(uint16_t *colors, unsigned planet, uint32_t tick) {
    if (tick < 4) return;
    unsigned phase = 1 + (tick-4)/9;
    cycle(colors+102,3,phase,1);
    if (!planet) {
        cycle(colors+82,7,1+(tick-4)/6,0);
        cycle(colors+89,7,phase,1);
    } else if (planet == 2) {
        cycle(colors+42,6,phase,0);
    } else if (planet == 5) {
        cycle(colors+55,7,phase,1);
        cycle(colors+88,8,phase,1);
        cycle(colors+108,2,1+(tick-4)/18,0);
    }
}

/* Road slopes and the original pose table are screen-relative. The 3D
   body rotates about its own axle, so uphill always lifts the grille. */
static int pitch_direction(unsigned h) {
    return h >= 8 && h < 24 ? -1 : 1;
}

int rnr_race_pitch(const RnrRaceCar *car) {
    if (!car->air && !car->fall) {
        int slope = car->road.slope;
        if (slope < -2 || slope > 2) return 0;
        return 2 * slope * pitch_direction(car->vehicle.heading & 31);
    }
    int z = (int8_t)car->vz;
    int tilt = z/4 - (z%4 < 0);
    if (car->fall || tilt < -4) tilt = -4;
    if (tilt > 4) tilt = 4;
    return tilt;
}

static void pose(JSV10_2Machine *m, unsigned i, unsigned model, const RnrRaceCar *car) {
    static const unsigned bases[4] = {0,6,0x60,0x66};
    unsigned h = car->vehicle.heading & 31;
    int tilt = rnr_race_pitch(car) * pitch_direction(h);
    unsigned index;
    if (car->wreck && car->wreck <= RNR_WRECK_TICKS)
        index = 45 + (car->wreck-1)/2;
    else if (tilt && tilt >= -4 && tilt <= 4)
        index = 12 + *RNR_TABLE(m->rom,0x203a + 32*(tilt + 4 - (tilt > 0)) + h);
    else
        index = *RNR_TABLE(m->rom,0x5b4c + h);
    if (index >= 50) index = 0;
    m->wram[0xb37+i] = (uint8_t)index;
    m->wram[0xb3b+i] = index < 45 ? *RNR_TABLE(m->rom,0x5b6c + h) : 0;
    /* Each 48x48 frame is six rows of six 4bpp tiles. The destination
       sheet is sixteen tiles wide. Wreck frames are shared by all cars. */
    unsigned frame = index + (index < 45 ? 45*rnr_chassis(model) : 180);
    const uint8_t *src = RNR_TABLE(m->rom,0x50000 + frame*0x480);
    uint8_t *dst = m->ppu.vram + 0x4000 + 32*bases[i];
    for (unsigned y = 0; y < 6; ++y)
        memcpy(dst + 512*y,src + 192*y,192);
}

static void driver(JSV10_2Machine *m, const RnrGridCar *base, const RnrRace *race, unsigned i) {
    uint8_t *r = m->wram;
    const RnrRaceCar *c = &race->cars[i];
    const RnrVehicle *v = &c->vehicle;
    position(r+0xdc+3*i,v->x);
    position(r+0xee + 3*i,v->y);
    r[0x48+i] = (uint8_t)v->speed;
    r[0x80+i] = (uint8_t)v->vx;
    r[0x84+i] = (uint8_t)v->vy;
    r[0xa45+i] = (uint8_t)(c->height >> 8);
    r[0xa4b+i] = c->road.height;
    r[0xb50+i] = 0;
    r[0xc7a+i] = v->heading;
    r[0xc86+i] = c->returning != 0;
    r[0xcc1+i] = c->wreck;
    /* The offline race-pad fixtures steer from road cells and gates. */
    r[0xc31+i] = c->road.cell;
    r[0xc35+i] = c->road.tile;
    r[0xc39+i] = c->cursor;
    r[0xc3d+i] = c->reverse;
    r[0xc41+i] = c->credit;
    r[0xc45+i] = c->elapsed;
    r[0xc4d+i] = c->rank;
    r[0xc7e + i] = c->air;
    r[0xc82+i] = c->fall == RNR_FALL_TICKS ? 0 : c->fall;
    r[0xcdd+i] = c->road.u;
    r[0xce1+i] = c->road.v;
    r[0xdf2+i] = base->model;
    r[0xdfe + i] = base->armor;
    r[0xe5b+i] = c->boost ? c->boost : v->burst;
    r[0xedf+i] = c->hp;
    r[0xef1+i] = c->laps;
    r[0xefd+i] = c->place;
    for (unsigned j = 0; j < 3; ++j) {
        unsigned id = base->equipment[j];
        r[0xe33+4*j+i] = (uint8_t)rnr_equip_encode(j,id);
    }
    for (unsigned j = 0; j < 3; ++j) {
        unsigned id = rnr_stock_index(r,i,base->equipment[j]);
        r[0xe91+4*id+i] = c->charges[j];
    }
    pose(m,i,base->model,c);

    /* Depth is independent of the viewport. Break ties by seat, so
       simultaneous overlaps never duplicate or omit a car. */
    unsigned depth = 0;
    for (unsigned j = 0; j < 4; ++j) {
        int32_t y = race->cars[j].vehicle.y;
        if (v->y < y || (v->y == y && j < i)) depth += 6;
    }
    r[0xb3f+i] = (uint8_t)depth;
    /* A dot marks an entire course cell. Rotate priority when several
       drivers occupy the same one. */
    uint8_t *dot = r + 0x13fa + 4*((i + r[0xc56]) & 3);
    unsigned cell = c->road.row < 8 && c->road.col < 8 ? c->road.cell : c->safe_cell;
    dot[0] = (uint8_t)(8 + 8*(cell % 8));
    dot[1] = (uint8_t)(8 + 8*(cell / 8));
    dot[2] = 0xec;
    dot[3] = (uint8_t)(0x30 + 2*i);
}

static void effects(uint8_t *r, const RnrRace *race) {
    for (unsigned i = 0; i < RNR_OBJECT_SLOTS; ++i) {
        unsigned k = 2*i;
        const RnrRaceObject *obj = &race->objects[i];
        r[0xf11+k] = obj->kind != 0;
        if (!obj->kind) continue;
        put_word(r+0xf41+k,0);
        position(r+0xf72+2*k,obj->x);
        position(r+0xfd2+2*k,obj->y);
        put_word(r+0x1031+k,(uint16_t)obj->z);
        r[0x11b1+k] = obj->tile;
        r[0x11e1+k] = obj->attr;
        r[0x1211+k] = obj->size == 32;
    }
}

/* Course preparation allocates private strips for all initial items.
   New drops can straddle a pair of shared strips. Give each affected
   strip a private copy after the loader's 300 reserved entries. */
enum { FIRST_COPY=0x2800, REF_TABLE=0x15dc0, TILE_TABLE=0x189c0 };
_Static_assert(RNR_GRID_ITEMS + 2*sizeof(((RnrRace *)0)->drops)/sizeof(RnrRaceDrop)
               <= (TILE_TABLE - REF_TABLE - FIRST_COPY)/2, "Drop strip pool is too small");

static void decal(uint8_t *r, unsigned col, unsigned row, unsigned tile, unsigned *used) {
    if (row >= 114 || col >= 383) return;
    for (unsigned x = col; x <= col+1; ++x) {
        uint8_t *entry = r + 0x10000 + 192*row + 2*(x/4);
        unsigned ref = word(entry), offset = word(r+REF_TABLE+ref);
        if (ref < FIRST_COPY) {
            if (!tile) continue;
            unsigned copy = FIRST_COPY + 8*(*used);
            ref = FIRST_COPY + 2*(*used)++;
            memcpy(r+TILE_TABLE+copy,r+TILE_TABLE+offset,8);
            put_word(entry,ref);
            put_word(r+REF_TABLE+ref,copy);
            offset = copy;
        }
        put_word(r+TILE_TABLE+offset+2*(x&3),tile ? 0x2000 + tile + (x-col) : 0);
    }
}

void rnr_race_view(JSV10_2Machine *m, const RnrGrid *grid, const RnrRace *race) {
    uint8_t *r = m->wram;
    r[0xc56] = (uint8_t)(1 + race->tick/3);
    r[0xbef] = race->phase == RACE_GRID ? (uint8_t)race->countdown : 0;
    r[0xbeb] = race->phase == RACE_GREEN;
    r[0x13c2] = r[0x13c4] = 0;
    scenery(m->ppu.cgram,grid->planet,race->tick);
    for (unsigned i = 0; i < 4; ++i)
        driver(m,&grid->cars[i],race,i);
    effects(r,race);
    unsigned used = RNR_GRID_ITEMS;
    for (unsigned i = 0; i < grid->item_count; ++i)
        if (race->taken[i] == 1)
            decal(r,grid->items[i].col,grid->items[i].row,0,&used);
    for (unsigned i = 0; i < sizeof race->drops / sizeof race->drops[0]; ++i) {
        const RnrRaceDrop *p = &race->drops[i];
        if (p->tile) decal(r,p->col,p->row,p->tile,&used);
    }
}
