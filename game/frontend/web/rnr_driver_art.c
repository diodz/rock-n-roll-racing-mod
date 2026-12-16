#include "rnr_driver_art.h"
#include "rnr_resource.h"
#include "rnr_roster.h"
#include "rnr_shop_art.h"
#include <math.h>
#include <string.h>

enum { WIDTH = 256, HEIGHT = 224, SKY = 104, PORTRAIT_X = 15, PORTRAIT_Y = 118 };

/* Only immutable artwork shared by all verified stores is cached. Edited
   faces and card text are resolved anew on every presentation, including
   the first frame after restoring a checkpoint or switching presets. */
static struct {
    uint8_t background[WIDTH * HEIGHT], sprites[0x1e00], font[0x400];
    uint8_t world[0x8000], homes[0x100], palette[512];
    int ready;
} art;

static unsigned pixel(const uint8_t *tile, unsigned x, unsigned y, int four) {
    const uint8_t *row = tile + 2*y;
    unsigned shift = 7-x;
    unsigned n = (row[0] >> shift & 1) | (row[1] >> shift & 1) << 1;
    if (four) n |= (row[16] >> shift & 1) << 2 | (row[17] >> shift & 1) << 3;
    return n;
}

static void sprite(uint8_t *dst, unsigned tile, unsigned x, unsigned y,
                   unsigned size, unsigned bank) {
    for (unsigned j = 0; j < size && y+j < SKY; ++j) {
        for (unsigned i = 0; i < size; ++i) {
            unsigned index = tile + (j >> 3)*16 + (i >> 3);
            unsigned n = pixel(art.sprites + 32*index, i&7, j&7, 1);
            if (n) dst[(y+j)*WIDTH + x+i] = (uint8_t)(bank+n);
        }
    }
}

static int prepare(const uint8_t *store) {
    if (!store) return 0;
    if (art.ready) return 1;
    uint8_t tiles[0x76c0], map[0x800];
    if (rnr_resource(store, 0x18, tiles, sizeof tiles) != sizeof tiles ||
        rnr_resource(store, 0x32, map, sizeof map) != sizeof map ||
        rnr_resource(store, 0x34, art.palette, 256) != 256 ||
        rnr_resource(store, 0x35, art.sprites, sizeof art.sprites) != sizeof art.sprites ||
        rnr_resource(store, 0x36, art.palette+256, 32) != 32 ||
        rnr_resource(store, 0x37, art.palette+320, 32) != 32 ||
        rnr_resource(store, 0x30, art.font, sizeof art.font) != sizeof art.font ||
        rnr_resource(store, 0x6e, art.world, sizeof art.world) != sizeof art.world ||
        rnr_resource(store, 0x6f, art.homes, sizeof art.homes) != sizeof art.homes) return 0;

    /* Scene 32 supplies the lower panel, arrows and title. The metal
       frame and stars above it come from separate sprite sheets. */
    for (unsigned y = SKY; y < HEIGHT; ++y) {
        for (unsigned x = 0; x < WIDTH; ++x) {
            unsigned cell = rnr_resource_word(map + (y>>3)*64 + (x>>3)*2);
            unsigned tile = cell & 1023;
            if (tile >= sizeof tiles / 32) return 0;
            unsigned u = (cell & 0x4000) ? 7-(x&7) : x&7;
            unsigned v = (cell & 0x8000) ? 7-(y&7) : y&7;
            unsigned n = pixel(tiles + 32*tile, u, v, 1);
            art.background[y*WIDTH+x] = (uint8_t)(n ? ((cell>>6)&112)+n : 0);
        }
    }
    const uint8_t *stars = RNR_TABLE(store, 0xac10);
    for (unsigned i = 0; i < 16; ++i, stars += 3) {
        if (stars[0] > WIDTH-8 || stars[1] > SKY-8 || stars[2] >= sizeof art.sprites / 32) return 0;
        sprite(art.background, stars[2], stars[0], stars[1], 8, 160);
    }
    static const uint8_t rim[] = {0x80,0x84,0x88,0x0c,0x84,0x88,0x0c,0x8c};
    for (unsigned i = 0; i < 8; ++i) sprite(art.background, rim[i], 32*i, 0, 32, 128);
    for (unsigned y = 32; y <= 96; y += 32) {
        sprite(art.background, 0x48, 0, y, 32, 128);
        sprite(art.background, 0x4c, 224, y, 32, 128);
    }
    art.ready = 1;
    return 1;
}

void rnr_driver_palettes(const uint8_t *store, uint8_t *globe, uint8_t *earth) {
    if (!prepare(store)) return;
    memcpy(globe, art.homes + 6*32, 32);
    memcpy(earth, art.homes, 32);
}

static void label(uint8_t *dst, unsigned x, unsigned y, const char *text) {
    for (; *text && x <= WIDTH-8; ++text, x+=8) {
        unsigned tile = (unsigned char)*text - 32u;
        if (tile >= sizeof art.font / 16) continue;
        for (unsigned j = 0; j < 8; ++j) {
            for (unsigned i = 0; i < 8; ++i) {
                unsigned n = pixel(art.font + 16*tile, i, j, 0);
                if (n) dst[(y+j)*WIDTH+x+i] = (uint8_t)(16+n);
            }
        }
    }
}

/* The map uses the low bytes of the world resource and the 8-bit
   texture uses the high bytes. A full revolution takes 720 ticks. */
static void planet(uint8_t *dst, int left, unsigned frame) {
    double angle = ((frame % 720) + 14) * (3.141592653589793 / 360);
    int a = (int)(396*cos(angle)), b = (int)(396*sin(angle));
    for (int y = 6; y < SKY; ++y) {
        for (int x = 14; x < 240; ++x) {
            int u = x-left-47, v = y-55;
            int tx = 72 + ((a*u - b*v) >> 8), ty = 72 + ((b*u + a*v) >> 8);
            if ((unsigned)tx >= 152 || (unsigned)ty >= 152) continue;
            unsigned tile = art.world[(ty>>3)*256 + 2*(tx>>3)];
            unsigned index = art.world[tile*128 + (ty&7)*16 + (tx&7)*2 + 1];
            if (index) dst[y*WIDTH+x] = (uint8_t)index;
        }
    }
}

static unsigned channel(unsigned bits, unsigned brightness) {
    unsigned shade = (bits & 31)*brightness/15;
    return (shade << 3) | (shade >> 2);
}

static int face(const uint8_t *store, const RnrAssets *assets, unsigned id,
                uint8_t *dst, unsigned size) {
    if (assets && assets->resource[id]) {
        memcpy(dst, assets->resource[id], size);
        return 1;
    }
    return rnr_resource(store, id, dst, size) == size;
}

static int selection(uint32_t *rgba, const uint8_t *store, const RnrAssets *assets,
                     unsigned hero, unsigned player, unsigned brightness, int left, unsigned frame,
                     int travel) {
    RnrDriverCard card;
    if (!rgba || player >= 4 || brightness > 15 || left < -100 || left > WIDTH ||
        !prepare(store) || !rnr_driver_card(&card, store, assets, hero)) return 0;
    uint8_t portrait[2048], palette[512], screen[WIDTH*HEIGHT];
    memcpy(palette, art.palette, sizeof palette);
    if (travel) {
        /* The two selectors share the animated sky. Only the lower panel,
           globe ramp, portrait and captions change on a planet visit. */
        static uint8_t worlds[224], backdrop[WIDTH*HEIGHT];
        static int ready;
        if (!ready) {
            uint8_t colors[512];
            if (rnr_resource(store,0x70,worlds,sizeof worlds) != sizeof worlds ||
                !rnr_shop_scene(store,0x33,0x34,backdrop,colors)) return 0;
            ready = 1;
        }
        memcpy(palette,worlds+32*(hero-RNR_HEROES),32);
        memcpy(screen,art.background,WIDTH*SKY);
        memcpy(screen+WIDTH*SKY,backdrop+WIDTH*SKY,WIDTH*(HEIGHT-SKY));
    } else {
        memcpy(palette,art.homes+32*card.globe,32);
        memcpy(screen,art.background,sizeof screen);
    }
    const uint8_t *tiles = portrait;
    if (card.driver) {
        tiles = card.driver + 30;
        memcpy(palette + 288, card.driver + 2078, 32);
    } else if (!face(store, assets, card.portrait, portrait, sizeof portrait) ||
               !face(store, assets, card.palette, palette + 288, 32)) return 0;

    planet(screen, left, frame);
    for (unsigned y = 0; y < 64; ++y) {
        for (unsigned x = 0; x < 64; ++x) {
            unsigned tile = (y>>3)*8 + (x>>3);
            unsigned n = pixel(tiles + 32*tile, x&7, y&7, 1);
            if (n) screen[WIDTH*(PORTRAIT_Y+y)+PORTRAIT_X+x] = (uint8_t)(144+n);
        }
    }
    if (travel) {
        const char *text = rnr_shop_text(store,0x93+hero-RNR_HEROES);
        for (unsigned y=112; y<=176 && *text; y+=8) {
            char line[21] = {0};
            unsigned n = 0;
            while (*text && *text != '\r') {
                if (n < 20) line[n++] = *text;
                ++text;
            }
            label(screen,88,y,line);
            if (*text) ++text;
        }
    } else {
        char turn[] = "PLAYER 1";
        turn[7] += (char)player;
        label(screen, 136, 112, turn);
        label(screen, 88, 128, card.name);
        label(screen, 88, 144, card.home);
        for (unsigned i = 0; i < 3; ++i) label(screen, 88, 152 + 8*i, card.lines[i]);
    }
    if (!travel && frame < 144 && ((frame + 16) & 32) == 0 && player < 2) {
        for (unsigned j = 0; j < 2; ++j) {
            for (unsigned i = 0; i < 14; ++i) {
                unsigned tile = 0xd0 + j*16 + i + (i >= 12 ? 2*player : 0);
                sprite(screen, tile, 72 + 8*i, 80 + 8*j, 8, 160);
            }
        }
    }

    uint32_t colors[256];
    for (unsigned i = 0; i < 256; ++i) {
        unsigned c = rnr_resource_word(palette + 2*i);
        colors[i] = 0xff000000u | channel(c, brightness) | channel(c>>5, brightness)<<8 |
                    channel(c>>10, brightness)<<16;
    }
    for (unsigned i = 0; i < sizeof screen; ++i) rgba[i] = colors[screen[i]];
    return 1;
}

int rnr_driver_art(uint32_t *rgba, const uint8_t *store, const RnrAssets *assets,
                   unsigned hero, unsigned player, unsigned brightness, int left, unsigned frame) {
    return selection(rgba,store,assets,hero,player,brightness,left,frame,0);
}

int rnr_planet_art(uint32_t *rgba, const uint8_t *store, const RnrAssets *assets,
                   unsigned world, unsigned brightness, int left, unsigned frame) {
    return world < RNR_PLANETS &&
           selection(rgba,store,assets,world+RNR_HEROES,0,brightness,left,frame,1);
}
