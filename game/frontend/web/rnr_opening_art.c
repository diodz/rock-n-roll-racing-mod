#include "rnr_opening_art.h"
#include "rnr_menu_pixels.h"
#include "rnr_resource.h"
#include "rnr_session.h"
#include "rnr_shop_art.h"
#include <string.h>

enum { TITLE = 1, MAIN, COUNT, DIFFICULTY, WIDTH = 256, HEIGHT = 224 };

/* Only immutable graphics live here. A restored screen depends entirely
   on the menu state, even when the previous frame was never rendered. */
static struct {
    uint8_t title[WIDTH*HEIGHT], sheet[0x4000], levels[0x1000], palette[512];
    int ready;
} art;

static int prepare(const uint8_t *store) {
    if (art.ready) return 1;
    uint8_t tiles[0xad80], map[0x800];
    if (rnr_resource(store,0x7a,tiles,sizeof tiles) != sizeof tiles ||
        rnr_resource(store,0x7b,map,sizeof map) != sizeof map ||
        rnr_resource(store,0x7c,art.palette,256) != 256 ||
        rnr_resource(store,0x7d,art.sheet,sizeof art.sheet) != sizeof art.sheet ||
        rnr_resource(store,0x7e,art.levels,sizeof art.levels) != sizeof art.levels ||
        rnr_resource(store,0x7f,art.palette+256,96) != 96) return 0;
    art.palette[0] = art.palette[1] = 0;
    /* The title is an 8-plane picture with a separate sprite palette. */
    for (unsigned y = 0; y < HEIGHT; ++y) {
        for (unsigned x = 0; x < WIDTH; ++x) {
            unsigned cell = rnr_resource_word(map + (y>>3)*64 + (x>>3)*2);
            unsigned tile = cell & 1023;
            if (tile >= sizeof tiles / 64) return 0;
            unsigned shift = cell & 0x4000 ? x&7 : 7-(x&7);
            unsigned row = cell & 0x8000 ? 7-(y&7) : y&7;
            const uint8_t *p = tiles + tile*64 + row*2;
            unsigned n = 0;
            for (unsigned i = 0; i < 8; i+=2) {
                n |= ((p[8*i] >> shift) & 1) << i;
                n |= ((p[8*i+1] >> shift) & 1) << (i+1);
            }
            art.title[y*WIDTH+x] = (uint8_t)n;
        }
    }
    art.ready = 1;
    return 1;
}

static void logo(uint8_t *screen, int y) {
    static const unsigned top[] = {64,68,460,72,76};
    static const unsigned body[] = {256,260,264,268,384,388,320,324,328,332,392,396};
    for (unsigned i = 0; i < 5; ++i)
        rnr_shop_tile(screen,art.sheet,16,top[i],53+32*i,y,32,160,0);
    for (unsigned i = 0; i < 12; ++i)
        rnr_shop_tile(screen,art.sheet,16,body[i],32+32*(i%6),y+32+32*(int)(i/6),32,160,0);
}

int rnr_title_drop(uint32_t *rgba, const uint8_t *store, unsigned light, int y) {
    if (light > 15 || y < -96 || y > HEIGHT || !prepare(store)) return 0;
    uint8_t screen[WIDTH*HEIGHT];
    memcpy(screen,art.title,sizeof screen);
    if (y > -96) logo(screen,y);
    rnr_shop_rgba(rgba,screen,art.palette,light);
    return 1;
}

static void backdrop(uint8_t *palette, unsigned dark) {
    for (unsigned i = 0; i < 256; i+=2) {
        unsigned c = rnr_resource_word(palette+i), out = 0;
        for (unsigned shift = 0; shift < 15; shift+=5) {
            unsigned n = (c >> shift) & 31;
            if (n > dark) out |= (n-dark) << shift;
        }
        palette[i] = (uint8_t)out;
        palette[i+1] = (uint8_t)(out>>8);
    }
}

int rnr_opening_art(uint32_t *rgba, const uint8_t *store, unsigned page, unsigned cursor,
                    int visible, unsigned light, unsigned choice, int locked, int *gold) {
    if (page < TITLE || page > DIFFICULTY || light > (page == TITLE ? 31 : 15) ||
        ((page == MAIN || page == DIFFICULTY) && cursor > 2) || !prepare(store)) return 0;
    *gold = 0;
    uint8_t screen[WIDTH*HEIGHT] = {0};
    if (page == TITLE) {
        uint8_t palette[512];
        memcpy(palette,art.palette,sizeof palette);
        if (light < 31) backdrop(palette,31-light);
        memcpy(screen,art.title,sizeof screen);
        logo(screen,8);
        rnr_shop_rgba(rgba,screen,palette,15);
        return 1;
    }
    logo(screen,8);
    unsigned limit = page == COUNT ? rnr_session_count_rows() : 0;
    if (page == COUNT) {
        for (unsigned i = 0; i < 2 && i < limit; ++i) {
            rnr_shop_tile(screen,art.sheet,16,452+4*i,64,112+40*i,32,128,0);
            for (unsigned j = 0; j < 4; ++j)
                rnr_shop_tile(screen,art.sheet,16,4*j,96+32*j,112+40*i,32,128,0);
        }
        if (visible) rnr_shop_tile(screen,art.sheet,16,448,32,112+40*!!cursor,32,144,0);
    } else {
        const uint8_t *labels = page == MAIN ? art.sheet+128*32 : art.levels;
        for (unsigned i = 0; i < 8; ++i)
            rnr_shop_tile(screen,labels,16,4*i+48*(i/4),80+32*(i%4),120+32*(i/4),32,128,0);
        if (visible) rnr_shop_tile(screen,art.sheet,16,448,48,112+24*cursor,32,144,0);
    }
    rnr_shop_rgba(rgba,screen,art.palette,light);
    if (page == COUNT && choice >= 1 && choice <= 4) {
        uint32_t rows[72*WIDTH];
        memcpy(rows,rgba+112*WIDTH,sizeof rows);
        *gold = rnr_count_rows(rgba,rows,choice,locked,limit);
    }
    return 1;
}
