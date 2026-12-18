#include "rnr_views.h"
#include "rnr_chile.h"
#ifdef RNR_LIBRARY
#include "rnr_fleet.h"
#include "rnr_series.h"
#endif
#include <stddef.h>
#include <string.h>

/* These buffers belong to presentation only. In particular, painting a
   different set of seats cannot affect the next simulation or its hash. */
enum { WIDTH = 256, WIDE = 342, HEIGHT = 224, PIXELS = WIDE * HEIGHT };
typedef struct { int valid, x, y, tick; } Lead;
static Lead history[4];
static RnrRaster raster;
static RnrView view;
static int chile;
static int poses[4], seats, lights, frame;
static uint32_t pixels[PIXELS];
/* Contiguous terrain, effects, vehicle ownership. Copy only active pixels. */
static uint16_t maps[PIXELS * 5 / 2];
static float commands[RNR_LIGHT_FLOATS];

#ifdef __EMSCRIPTEN__
_Static_assert(offsetof(RnrView, hud) == 16 * 4 && offsetof(RnrView, cars) == 29 * 4 &&
               offsetof(RnrView, sprites) == 77 * 4 && sizeof(RnrView) == 221 * 4,
               "Update web/race-views.js for the new scene layout");
#endif

void rnr_views_reset(void) {
    memset(history, 0, sizeof history);
    rnr_light_reset();
    raster.ram = NULL;
}

void rnr_views_prepare(const uint8_t *ram, const uint8_t *video, const uint16_t *colors,
                       const int frames[4], int count, int wide, int hd, int light, int now,
                       unsigned planet, unsigned world) {
    seats = count;
    frame = now;
    lights = hd ? light : 0;
    memcpy(poses, frames, sizeof poses);
    rnr_raster_prepare(&raster, ram, video, colors);
    chile = 0;
#ifdef RNR_LIBRARY
    if (world == RNR_WORLD_CHILE) {
        const RnrCourse *course = rnr_series_course(ram[0x13bf]);
        chile = rnr_chile_prepare(&raster, course ? course->name : NULL);
    }
#endif
    if (!chile && world >= 7) rnr_raster_world(&raster, world);
    raster.width = view.width = wide ? WIDE : WIDTH;
    raster.height = view.height = HEIGHT;
    int length = view.width * HEIGHT;
    raster.output = view.pixels = pixels;
    raster.tiles = view.maps = hd ? maps : NULL;
    /* 0 = pixels, 1 = replacement pack, 2 = one packed Family texture.
       A non-null map with no visibility table signals packed output. */
    raster.effects = hd == 1 ? maps + length : NULL;
    raster.owners = hd == 1 ? (uint8_t *)(maps + 2 * length) : NULL;
    view.visible = hd == 1 ? raster.visible : NULL;
    view.light = commands;
    view.planet = (int)planet;
    view.track = ram[0x13bf];
}

static unsigned word(const uint8_t *p) {
    return p[0] | (unsigned)p[1] << 8;
}

/* Keep the signed 16.8 coordinates intact through subtraction. In
   particular, the integer part of -0.5 is -1 on the scrolling map. */
static int fixed(const uint8_t *p) {
    return (int16_t)word(p + 1) * 256 + p[0];
}
static int floor_px(int value) {
    return value / 256 - (value % 256 < 0);
}

static int approach(int current, int target, int step) {
    if (target > current + step) return current + step;
    if (target < current - step) return current - step;
    return target;
}

static uint32_t sheets[4][RNR_SHEET_WORDS];
static uint8_t custom[4];

int rnr_view_sheet(unsigned car, const uint32_t *pixels) {
    if (car >= 4) return 0;
    custom[car] = pixels != NULL;
    if (pixels) memcpy(sheets[car], pixels, sizeof sheets[car]);
    return 1;
}

/* Use the same draw order and depth as a priority-3 OBJ. Clear the HD
   replacement identity so a stock chassis cannot cover a new body. */
static void body(int id, unsigned seat, int x, int y, int heading) {
    const uint32_t *p = sheets[seat] + heading * 48 * 48;
    int end = x + 48 <= view.width ? 48 : view.width - x;
    for (int j = y < 0 ? -y : 0; j < 48 && j + y < HEIGHT; ++j) {
        int start = (y + j) * view.width + x;
        for (int i = x < 0 ? -x : 0; i < end; ++i) {
            const int k = start + i;
            uint32_t color = p[j * 48 + i];
            if (!color || raster.depth[k] > 10) continue;
            raster.output[k] = color;
            raster.depth[k] = 10;
            rnr_overlay_cell(&raster,k,id+1,UINT16_MAX);
        }
    }
}

static void vehicle(int id, int x, int y) {
    static const int bases[] = {0, 6, 0x60, 0x66};
    const uint8_t *r = raster.ram;
    if (r[0xc86+id] || (!r[0xedf+id] && !r[0xcc1+id])) return;
    x += (int8_t)r[0xb50+id];
    y -= r[0xa45+id];
    if (x >= view.width || y >= HEIGHT || x <= -48 || y <= -48) return;
    int tile = bases[id], flip = r[0xb3b+id] != 0;
    int attr = 0x30 + 2*id + (flip ? 64 : 0);
    const int32_t car[RNR_CAR_WORDS] = {
        id, x, y, r[0xdf2+id], r[0xc7a+id] & 31, flip, poses[id],
        r[0x2a2+id], r[0xedf+id], r[0xa45+id], r[0xe5b+id], (int8_t)r[0x48+id]
    };
    int32_t *shown = view.cars + RNR_CAR_WORDS * view.car_count++;
    memcpy(shown, car, sizeof car);
    unsigned seat = id;
#ifdef RNR_LIBRARY
    seat = rnr_fleet_seat(r,id);
#endif
    if (id < seats && custom[seat] && car[8] && r[0xb37+id] < 45 && poses[id] < 225) {
        shown[6] = -1;
        body(id, seat, x, y, car[4]);
        return;
    }
    rnr_sprite(&raster, x+(flip ? 16 : 0), y, 32, tile, attr, id+1, 0);
    rnr_sprite(&raster, x+(flip ? 0 : 32), y, 16, tile+4, attr, id+1, 0);
    rnr_sprite(&raster, x+(flip ? 0 : 32), y+16, 16, tile+36, attr, id+1, 0);
    for (int i = 0; i < 3; ++i)
        rnr_sprite(&raster, x+(flip ? 2-i : i)*16, y+32, 16, tile+64+2*i, attr, id+1, 0);
}

const RnrView *rnr_view_draw(int car, int look, int max_hp, int pickup) {
    const uint8_t *r = raster.ram;
    if (!r || (unsigned)car >= (unsigned)seats || (unsigned)car >= 4) return NULL;
    int cx = fixed(r + 0xdc + 3*car), cy = fixed(r + 0xee + 3*car);
    /* Advance the lead once per vehicle update, even when display frames
       are skipped. Keep it in 256-wide coordinates across aspect changes. */
    Lead *prev = &history[car];
    int tick = r[0xc56], step = 2 * ((tick - prev->tick) & 255);
    int tx = look & 255, ty = 100 + 2 * ((look >> 8) - 44);
    int ox = prev->valid ? approach(prev->x, tx, step) : tx;
    int y = prev->valid ? approach(prev->y, ty, step) : ty;
    *prev = (Lead){1, ox, y, tick};
    int x = ox + (view.width - WIDTH) / 2;
    view.car = car;
    view.x = x;
    view.y = y;
    view.left = floor_px(2*cx) + 456 - x;
    view.top = floor_px(cy) + 325 - y;
    view.car_count = view.sprite_count = 0;
    rnr_terrain(&raster, view.left, view.top);
    if (chile) rnr_chile_draw(&raster, chile, view.left, view.top);

    /* Respect the original OAM order, including overlaps and bridges. */
    for (int slot = 18; slot >= 0; slot -= 6) {
        for (int i = 0; i < 4; ++i) {
            if (r[0xb3f+i] != slot) continue;
            vehicle(i, x + 2*floor_px(fixed(r + 0xdc + 3*i) - cx),
                    y + floor_px(fixed(r + 0xee + 3*i) - cy));
        }
    }
    for (int k = 46; k >= 0; k -= 2) {
        if (!r[0xf11+k]) continue;
        unsigned handler = word(r + 0xf41+k);
        if (handler == 0x8aba || handler == 0x8b18 || handler == 0x8b27) continue;
        int sx = x + 2*floor_px(fixed(r+0xf72+2*k)-cx);
        int sy = y + floor_px(fixed(r+0xfd2+2*k)-cy) - (int16_t)word(r+0x1031+k);
        int size = r[0x1211+k] & 1 ? 32 : 16;
        if (sx >= view.width || sy >= HEIGHT || sx+size <= 0 || sy+size <= 0) continue;
        int tile = r[0x11b1+k], attr = r[0x11e1+k];
        const int32_t sprite[RNR_SPRITE_WORDS] = {k/2, sx, sy, size, tile, attr};
        memcpy(view.sprites + RNR_SPRITE_WORDS * view.sprite_count++, sprite, sizeof sprite);
        rnr_sprite(&raster, sx, sy, size, tile, attr, 0, 1);
    }
    rnr_hud(&raster, car, seats, x, y, max_hp, pickup, view.hud);
    view.light_count = rnr_light_prepare(commands, car, frame, lights, view.planet, view.track,
                                         view.left, view.top, view.car_count, view.cars);
    return &view;
}
