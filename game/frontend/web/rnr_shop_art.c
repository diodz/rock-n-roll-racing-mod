#include "rnr_shop_art.h"
#include "rnr_paint.h"
#include "rnr_views.h"
#include "rnr_resource.h"
#include <string.h>

enum { WIDTH = 256, HEIGHT = 224 };

/* Only the common sheets are immutable across verified libraries. Resolve
   paint, poses, text and prices again on each presentation after a restore. */
static struct {
    uint8_t tiles[0x76c0], font[0x800];
    uint8_t scene[WIDTH * HEIGHT], palette[512], merchant[2048], crane[8192];
    int shared, ready;
} shop;

static unsigned pixel(const uint8_t *tile, unsigned x, unsigned y, int four) {
    const uint8_t *p = tile + 2*y;
    unsigned s = 7-x;
    unsigned n = (p[0] >> s & 1) | (p[1] >> s & 1) << 1;
    if (four) n |= (p[16] >> s & 1) << 2 | (p[17] >> s & 1) << 3;
    return n;
}

int rnr_shop_scene(const uint8_t *store, unsigned map, unsigned colors,
                   uint8_t *screen, uint8_t *palette) {
    if (!shop.shared) {
        if (rnr_resource(store, 0x18, shop.tiles, sizeof shop.tiles) != sizeof shop.tiles ||
            rnr_resource(store, 0x31, shop.font, sizeof shop.font) != sizeof shop.font) return 0;
        shop.shared = 1;
    }
    memset(palette, 0, 512);
    unsigned length = colors == 0x6b ? 512 : colors == 0x8e ? 192 : 256;
    if (rnr_resource(store, colors, palette, length) != length) return 0;
    palette[0] = palette[1] = 0;
    memset(screen, 0, WIDTH*HEIGHT);
    if (!map) return 1;
    /* The podium has a second screen to the right. Only the first is visible. */
    uint8_t cells[0x1000];
    unsigned size = map == 0x84 ? 0x1000 : 0x800;
    if (rnr_resource(store, map, cells, size) != size) return 0;
    return rnr_shop_layer(screen,shop.tiles,sizeof shop.tiles,cells,-1);
}

int rnr_shop_layer(uint8_t *screen, const uint8_t *tiles, unsigned bytes,
                   const uint8_t *map, int priority) {
    for (unsigned y = 0; y < HEIGHT; ++y) {
        for (unsigned x = 0; x < WIDTH; ++x) {
            unsigned cell = rnr_resource_word(map + (y>>3)*64 + (x>>3)*2);
            if (priority >= 0 && ((cell>>13)&1) != (unsigned)priority) continue;
            unsigned tile = cell & 1023;
            if (tile >= bytes / 32) return 0;
            unsigned u = (cell & 0x4000) ? 7-(x&7) : x&7;
            unsigned v = (cell & 0x8000) ? 7-(y&7) : y&7;
            unsigned n = pixel(tiles + 32*tile, u, v, 1);
            if (n) screen[y*WIDTH+x] = (uint8_t)(((cell>>6)&112)+n);
        }
    }
    return 1;
}

/* Draw an OBJ rectangle from a 4-plane sheet with caller-selected stride.
   A car can cross the right edge before the screen goes dark. */
void rnr_shop_tile(uint8_t *screen, const uint8_t *sheet, unsigned columns,
                   unsigned tile, int x, int y, unsigned size, unsigned bank, int flip) {
    for (unsigned j = 0; j < size; ++j) {
        if ((unsigned)y+j >= HEIGHT) continue;
        for (unsigned i = 0; i < size; ++i) {
            if ((unsigned)x+i >= WIDTH) continue;
            unsigned u = flip ? size-1-i : i;
            unsigned index = tile + (j>>3)*columns + (u>>3);
            unsigned n = pixel(sheet + 32*index, u&7, j&7, 1);
            if (n) screen[((unsigned)y+j)*WIDTH+(unsigned)x+i] = (uint8_t)(bank+n);
        }
    }
}

void rnr_shop_label(uint8_t *screen, int x, unsigned y, unsigned bank, const char *text) {
    int start = x;
    for (; *text && y <= HEIGHT-8; ++text) {
        if (*text == '\r') { x = start; y += 8; continue; }
        if (x >= WIDTH) continue;
        unsigned tile = (unsigned char)*text - 32u;
        if (tile < sizeof shop.font / 16) {
            for (unsigned j = 0; j < 8; ++j) {
                for (unsigned i = 0; i < 8; ++i) {
                    unsigned n = pixel(shop.font + 16*tile, i, j, 0);
                    unsigned dest = (unsigned)x+i;
                    if (n && dest < WIDTH) screen[(y+j)*WIDTH+dest] = (uint8_t)(bank+n);
                }
            }
        }
        x += 8;
    }
}

const char *rnr_shop_text(const uint8_t *store, unsigned id) {
    if (id > 0xaf) return "";
    unsigned offset = rnr_resource_word(RNR_TABLE(store, 0xdfb6 + 2*id));
    if (offset < 0xdfb6 || offset >= 0xf454) return "";
    return (const char *)RNR_TABLE(store, offset);
}

void rnr_shop_money(char out[16], unsigned dollars) {
    char digits[14];
    unsigned n = 0;
    do {
        if ((n&3) == 3) digits[n++] = ',';
        digits[n++] = (char)('0' + dollars%10);
        dollars /= 10;
    } while (dollars);
    *out++ = '$';
    while (n) *out++ = digits[--n];
    *out = 0;
}

static unsigned channel(unsigned c, unsigned brightness) {
    unsigned n = (c&31)*brightness/15;
    return (n << 3) | (n >> 2);
}

void rnr_shop_rgba(uint32_t *rgba, const uint8_t *screen, const uint8_t *palette, unsigned brightness) {
    uint32_t colors[256];
    for (unsigned i = 0; i < 256; ++i) {
        unsigned c = rnr_resource_word(palette + 2*i);
        colors[i] = 0xff000000u | channel(c, brightness) | channel(c>>5, brightness)<<8 |
                    channel(c>>10, brightness)<<16;
    }
    for (unsigned i = 0; i < WIDTH*HEIGHT; ++i) rgba[i] = colors[screen[i]];
}

static int prepare(const uint8_t *store) {
    if (shop.ready) return 1;
    if (!rnr_shop_scene(store, 0x1a, 0x1b, shop.scene, shop.palette) ||
        rnr_resource(store, 0x1c, shop.merchant, sizeof shop.merchant) != sizeof shop.merchant ||
        rnr_resource(store, 0x1d, shop.palette+352, 32) != 32 ||
        rnr_resource(store, 0x1e, shop.crane, sizeof shop.crane) != sizeof shop.crane ||
        rnr_resource(store, 0x1f, shop.palette+384, 64) != 64) return 0;
    rnr_shop_tile(shop.scene, shop.merchant, 8, 0, 16, 8, 64, 176, 0);
    shop.ready = 1;
    return 1;
}

typedef struct {
    int x, y, flip;
    unsigned pose;
} DisplayCar;

/* Keep the three-stop controller, motor and delivery clock in the journal.
   Only the display expands the moving window back into a fixed lineup. */
enum { FIRST_BAY = 56, BAY_WIDTH = 48, FIRST_HOOK = FIRST_BAY + 8 };
void rnr_shop_layout(RnrShopView *v, const uint8_t *store) {
    if (!rnr_model_valid(RNR_HATCH) || v->four || v->slot > 2) return;
    unsigned shifted = v->models[2] == RNR_HATCH;
    unsigned x = v->claw_x, stop = rnr_claw_rail[v->slot];
    v->four = 1;
    v->slot += shifted;
    if (shifted) {
        v->models[2] = v->models[1];
        v->models[1] = v->models[0];
        v->models[0] = RNR_BUS_DATA(store,0x929c+v->planet);
    }
    v->models[3] = RNR_HATCH;
    v->paints[3] = v->paints[0];
    if (v->animation > RNR_CLAW_DELIVERY) {
        unsigned start = FIRST_HOOK + BAY_WIDTH*v->slot;
        v->claw_x = start + (x-stop)*(RNR_CLAW_EXIT-start)/(RNR_CLAW_EXIT-stop);
    } else {
        unsigned segment = x > rnr_claw_rail[1];
        unsigned from = rnr_claw_rail[segment], to = rnr_claw_rail[segment+1];
        v->claw_x = FIRST_HOOK + (shifted+segment)*BAY_WIDTH + (x-from)*BAY_WIDTH/(to-from);
    }
}

/* Retain the original rail and turntable artwork. Each model gets an
   unscaled 48-pixel sprite and a separate bay between the paint and frame. */
static void four_bays(uint8_t *screen) {
    for (unsigned y=96; y<208; ++y) {
        uint8_t *row = screen + y*WIDTH + FIRST_BAY;
        const uint8_t *source = shop.scene + y*WIDTH + 68;
        for (unsigned x=0; x<BAY_WIDTH; ++x) row[x] = source[(x*56+28)/BAY_WIDTH];
        for (unsigned i=1; i<4; ++i) memcpy(row+i*BAY_WIDTH,row,BAY_WIDTH);
    }
}

/* Lower the claw, close it around the selected model, lift and travel to
   the exit. Both the raster and the HD mask use these same coordinates. */
static unsigned lift(const RnrShopView *v) {
    if (v->text_id != RNR_SHOP_SUCCESS || v->animation <= 36) return 0;
    return v->animation < 70 ? v->animation-36 : 34;
}
static unsigned travel(const RnrShopView *v) {
    if (v->animation <= RNR_CLAW_DELIVERY) return 0;
    return 2*(v->animation-RNR_CLAW_DELIVERY);
}

static DisplayCar display_car(const RnrShopView *v, unsigned slot) {
    static const unsigned x[] = {65,121,176};
    DisplayCar car = {v->four ? FIRST_BAY-8 + BAY_WIDTH*(int)slot : (int)x[slot], 141, 1, 2};
    if (slot == v->slot) {
        unsigned phase = v->rotation;
        car.flip = phase > 12;
        car.pose = car.flip ? 24-phase : phase;
        if (!v->four) car.x += (int)travel(v);
        else if (v->animation > RNR_CLAW_DELIVERY) car.x = (int)v->claw_x - 16;
        car.y -= (int)lift(v);
    }
    return car;
}

void rnr_shop_sprites(const RnrShopView *view, uint8_t *sprites) {
    for (unsigned i = 0; i < 3; ++i) {
        DisplayCar car = display_car(view, i);
        uint8_t *obj = sprites + 4*(2+i);
        obj[0] = (uint8_t)(car.x > 255 ? 255 : car.x);
        obj[1] = (uint8_t)car.y;
        obj[3] = (uint8_t)(car.flip ? 64 : 0);
    }
    sprites[40] = 16;
    sprites[41] = 8;
}

static void crane(uint8_t *screen, const RnrShopView *v) {
    static const uint8_t fingers[][2] = {{0,0x44},{4,0x48},{8,0x4c},{12,0x80},{0x40,0x84}};
    int x = v->claw_x, y = 104;
    unsigned grip = 0;
    if (v->text_id == RNR_SHOP_SUCCESS) {
        unsigned t = v->animation;
        y += t > 34 ? 34 - (int)lift(v) : (int)t;
        grip = t > 37 ? 2 : t < 12 ? 0 : t < 17 ? 1 : t < 22 ? 2 : t < 27 ? 3 : 4;
    }
    /* The cable ends at the rail. During pickup the two segments move
       with the hook, and the rail masks the portion above its bottom. */
    for (int row = 104; row < y; ++row) {
        unsigned vrow = (unsigned)(row - y) & 31;
        for (unsigned i = 0; i < 32 && (unsigned)x+i < WIDTH; ++i) {
            unsigned tile = 0x8c + (vrow>>3)*16 + (i>>3);
            unsigned shade = pixel(shop.crane + tile*32, i&7, vrow&7, 1);
            if (shade) screen[row*WIDTH+x+i] = (uint8_t)(192+shade);
        }
    }
    rnr_shop_tile(screen, shop.crane, 16, 0xc0, x, 88, 32, 192, 0);
    rnr_shop_tile(screen, shop.crane, 16, fingers[grip][1], x+12, y+11, 32, 192, 0);
    rnr_shop_tile(screen, shop.crane, 16, 0x88, x, y, 32, 192, 0);
    rnr_shop_tile(screen, shop.crane, 16, fingers[grip][0], x-12, y+11, 32, 192, 0);
}

static void details(uint8_t *screen, const uint8_t *store, const RnrShopView *v) {
    char player[] = "PLAYER 1", money[16];
    player[7] += (char)v->player;
    rnr_shop_label(screen, 104, 16, 0, player);
    unsigned msg = v->text_id;
    if (msg != RNR_SHOP_NORMAL && msg != RNR_SHOP_SUCCESS) {
        rnr_shop_label(screen, 104, 32, 0, rnr_shop_text(store, 0xa7));
        const char *line = msg == RNR_SHOP_PAINT_TAKEN ? "COLOR IN USE" :
            rnr_shop_text(store, msg == RNR_SHOP_NO_MONEY ? 0x21 : msg == RNR_SHOP_OWNED ? 0x3e : 0x3d);
        rnr_shop_label(screen, 104, 48, 0, line);
        return;
    }
    if (!v->versus) {
        rnr_shop_money(money, v->cash);
        rnr_shop_label(screen, 104, 32, 0, rnr_shop_text(store, 0x1f));
        rnr_shop_label(screen, 160, 32, 0, money);
    }
    if (v->models[v->slot] == RNR_HATCH) {
        rnr_shop_label(screen, 104, 48, 0, "POCKET ROCKET");
    } else {
        rnr_shop_label(screen, 104, 48, 0, rnr_shop_text(store, 0x46));
        rnr_shop_label(screen, 152, 48, 0, rnr_shop_text(store, 0x19 + v->models[v->slot]));
    }
    if (v->versus) return;
    rnr_shop_money(money, v->cost);
    rnr_shop_label(screen, 104, 56, 0, rnr_shop_text(store, 0x20));
    rnr_shop_label(screen, 152, 56, 0, money);
}

/* Keep the original EXIT and BUY buttons. The remaining 90 pixels fit
   up to nine enamel strips, using the 32 free colors after the claw. */
static void swatches(uint8_t *screen, uint8_t *palette, const uint8_t *store,
                     const RnrShopView *v, unsigned count) {
    static const char *const names[] = {
        "BLUE","","BLACK","YELLOW","RED","GREEN","ORANGE","SILVER","PURPLE","WHITE"
    };
    enum { FOCUS=252, TICK=253, BLACK=254 };
    static const uint8_t ink[][3] = {{31,30,0},{31,31,31},{0,0,0}};
    for (unsigned i=0; i<3; ++i) rnr_paint_rgb(palette+2*(FOCUS+i),ink[i]);
    unsigned model = v->models[v->slot], shown = v->paints[v->slot];
    unsigned label = v->cursor < 2 ? shown : rnr_paint_at(model,v->cursor-2);
    rnr_shop_label(screen,184,16,0,names[label]);
    for (unsigned i=0; i<count; ++i) {
        unsigned id = rnr_paint_at(model,i), bank = 224 + 3*i;
        unsigned y = 123 + 90*i/count, height = 123 + 90*(i+1)/count - y;
        int focus = v->text_id != RNR_SHOP_SUCCESS && v->cursor == 2+i;
        uint8_t ramp[12];
        rnr_paint_ramp(ramp,store,id,1);
        for (unsigned k=0; k<3; ++k) memcpy(palette+2*(bank+k),ramp+2+4*k,2);
        for (unsigned j=0; j<height; ++j) {
            uint8_t *row = screen + WIDTH*(y+j) + 18;
            memset(row,focus ? FOCUS : BLACK,36);
            if (!j || j==height-1) continue;
            memset(row+1,BLACK,34);
            if (j==1 || j==height-2) continue;
            memset(row+2,bank+1,32);
            memset(row+2,bank,j==2 ? 31 : 1);
            memset(row+33,bank+2,1);
            if (j==height-3) memset(row+3,bank+2,31);
            /* The white pointer marks the paint currently on the cars
               even while the player browses another color or BUY. */
            if (id == shown) {
                unsigned d = j < height/2 ? height/2-j : j-height/2;
                memset(row+3,BLACK,7);
                if (d <= 2) memset(row+4,TICK,5-2*d);
            }
        }
    }
}

int rnr_shop_art(uint32_t *rgba, const uint8_t *store, RnrShopView *view) {
    if (!rgba || !store || !view || view->player >= 4 || view->slot >= 3 ||
        view->brightness > 15 || view->text_id > RNR_SHOP_SUCCESS ||
        view->rotation >= 24 || view->claw_x > RNR_CLAW_EXIT || !prepare(store)) return 0;
    rnr_shop_layout(view,store);
    unsigned model = view->models[view->slot], count = rnr_paint_count(model);
    if (view->cursor >= count+2) return 0;
    uint8_t screen[WIDTH*HEIGHT], palette[512];
    memcpy(screen, shop.scene, sizeof screen);
    memcpy(palette, shop.palette, sizeof palette);
    if (view->four) four_bays(screen);
    rnr_model_menu_begin(screen);
    for (unsigned i = 0; i < (view->four ? 4 : 3); ++i) {
        unsigned paint = view->paints[i], model = view->models[i];
        if (paint > 9 || !rnr_model_valid(model)) return 0;
        if (model == RNR_HATCH) {
            DisplayCar hatch = display_car(view,i);
            if (!rnr_hatch_sprite(screen,palette,160,hatch.x+8,hatch.y+8,paint,hatch.pose,hatch.flip)) return 0;
            continue;
        }
        /* Stock models preview the same paint. Share their ramp so the
           hatch can use bank 160 without touching the merchant at 176. */
        unsigned bank = view->four ? 128 : 128+16*i;
        if (!view->four || !i) {
            uint8_t *ramp = palette + 2*bank;
            rnr_paint_ramp(ramp,store,paint,1);
            memcpy(ramp+12,RNR_TABLE(store,0x590d+32*(paint>=6 ? 0 : paint)+12),20);
        }
        DisplayCar car = display_car(view, i);
        rnr_model_menu_car(model,car.x+8,car.y+8,car.pose,car.flip,paint,bank);
        unsigned offset = 0x50000 + (45*model + car.pose)*0x480;
        rnr_shop_tile(screen, RNR_TABLE(store, offset), 6, 0, car.x+8, car.y+8, 48, bank, car.flip);
    }
    rnr_model_menu_end(screen);
    int custom = rnr_model_paints(model) != RNR_STOCK_PAINTS;
    if (view->text_id != RNR_SHOP_SUCCESS && (!custom || view->cursor < 2)) {
        unsigned y = RNR_BUS_DATA(store, 0x926f + view->cursor);
        rnr_shop_tile(screen, shop.crane, 16, 0xc4, 20, (int)y, 32, 208, 0);
    }
    if (custom) swatches(screen,palette,store,view,count);
    crane(screen, view);
    details(screen, store, view);
    if (view->four && view->text_id != RNR_SHOP_SUCCESS) {
        /* Confirm the new selection immediately while the claw catches up. */
        int center = FIRST_BAY + BAY_WIDTH*view->slot + BAY_WIDTH/2;
        for (int j=0; j<6; ++j)
            memset(screen+(198+j)*WIDTH+center-j,1,2*j+1);
    }
    if (view->banner && view->player < 2 && view->frame < 120 && ((view->frame+16)&32) == 0 &&
        view->text_id == RNR_SHOP_NORMAL) {
        rnr_shop_label(screen, 96, 104, 0, rnr_shop_text(store, 0x8a));
        rnr_shop_label(screen, 192, 104, 0, rnr_shop_text(store, 0x8b + view->player));
    }
    rnr_model_menu_finish(screen,palette,view->brightness);
    rnr_shop_rgba(rgba, screen, palette, view->brightness);
    return 1;
}
