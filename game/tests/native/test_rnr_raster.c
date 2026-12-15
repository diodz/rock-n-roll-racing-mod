/* Tiny synthetic course. No cartridge, browser or GPU required. */
#include "rnr_raster.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define CHECK(cond) do { if (!(cond)) { \
    fprintf(stderr, "raster line %d: %s\n", __LINE__, #cond); exit(EXIT_FAILURE); \
} } while (0)

enum { W = 16, H = 8, FLOOR = 0x0401, OVERLAY = 0xc802, RAISED = 0x2000 };
static const uint32_t red = 0xff0000ffu, blue = 0xffff0000u, green = 0xff00ff00u;
static RnrRaster r;
static uint8_t ram[0x20000], vram[0x10000], owners[W*H];
static uint16_t colors[256], tiles[W*H], effects[W*H];
static uint32_t pixels[W*H];

static void word(int offset, unsigned value) {
    ram[offset] = (uint8_t)value;
    ram[offset+1] = (uint8_t)(value >> 8);
}

static void layers(unsigned bg, unsigned fg) {
    /* The map stores groups of four horizontally adjacent cells. */
    word(0x10000,2);
    word(0x15dc2,8);
    for (int i = 0; i < 8; i += 2) {
        word(0x189c0+i,fg);
        word(0x189c8+i,bg);
    }
}

static void prepare(void) {
    rnr_raster_prepare(&r,ram,vram,colors);
}

static void terrain(void) {
    colors[16+15] = 31;
    colors[32+3] = 31 << 10;
    colors[129] = 31 << 5;
    colors[1] = 0x7fff;
    /* A solid red floor under a single blue pixel at the bottom right.
       Both flips move it to the top left of each cell. */
    memset(vram+0x8020,0xff,32);
    vram[0x804e] = vram[0x804f] = 1;
    prepare();
    layers(FLOOR,OVERLAY);
    rnr_terrain(&r,0,0);
    CHECK(r.visible[1] && r.visible[2]);
    for (int i = 0; i < W*H; ++i) {
        int front = i == 0 || i == 8;
        CHECK(tiles[i] == (front ? OVERLAY : FLOOR));
        CHECK(pixels[i] == (front ? blue : red));
    }
    layers(FLOOR | RAISED,OVERLAY);
    rnr_terrain(&r,0,0);
    CHECK(pixels[0] == red && tiles[0] == (FLOOR | RAISED));
    layers(FLOOR | RAISED,OVERLAY | RAISED);
    rnr_terrain(&r,0,0);
    CHECK(pixels[0] == blue && tiles[0] == (OVERLAY | RAISED));

    /* Last column of edge row -1. Clip the right and bottom tiles too. */
    word(0x15dca,16);
    word(0x189d6,FLOOR);
    rnr_terrain(&r,-1,-1);
    CHECK(pixels[0] == red && tiles[0] == FLOOR);
    CHECK(pixels[W+1] == blue && pixels[W*H-1] == red);
    /* Redrawing after a live upload must update the flipped row cache. */
    vram[0x804e] = vram[0x804f] = 2;
    prepare();
    rnr_terrain(&r,0,0);
    CHECK(pixels[0] == red && pixels[1] == blue);
}

static void worlds(void) {
    uint32_t colors_seen[3];
    colors[15] = 31;
    memset(vram+0x8000+32*1014,0xff,32);
    prepare();
    for (unsigned i = 0; i < 3; ++i) {
        rnr_raster_world(&r,7+i);
        layers(0,FLOOR);
        rnr_terrain(&r,0,0);
        colors_seen[i] = pixels[0];
        CHECK(pixels[0] != red && tiles[0] == FLOOR);
        CHECK(r.palette[15] == red && r.palette[129] == green && r.palette[1] == UINT32_MAX);
        layers(0,1014);
        rnr_terrain(&r,0,0);
        CHECK(pixels[0] == red && tiles[0] == 1014);
        prepare();
        layers(0,FLOOR);
        rnr_terrain(&r,0,0);
        CHECK(pixels[0] == red);
    }
    CHECK(colors_seen[0] != colors_seen[1] && colors_seen[1] != colors_seen[2] &&
          colors_seen[2] != colors_seen[0]);
}

static void overlays(void) {
    layers(FLOOR | RAISED,OVERLAY);
    rnr_terrain(&r,0,0);
    for (int j = 0; j < 8; ++j) vram[0x6800+2*j] = 0xff;
    /* The bridge beats lower-priority sprites, including their HD masks. */
    rnr_sprite(&r,0,0,8,0x40,0x21,3,0);
    CHECK(pixels[0] == red && !owners[0] && tiles[0] == (FLOOR | RAISED));
    rnr_sprite(&r,0,0,8,0x40,0x31,3,0);
    CHECK(pixels[0] == green && owners[0] == 3 && tiles[0] == UINT16_MAX);
    for (int flip = 0; flip < 4; ++flip) {
        rnr_sprite(&r,0,0,8,0x40,0x31u | ((unsigned)flip << 6),0,1);
        int x = flip & 1 ? 6 : 1, y = flip & 2 ? 5 : 2;
        CHECK(effects[2*W+1] == (x | (y << 7) | (flip << 14)));
        CHECK(!owners[0] && tiles[0] == UINT16_MAX);
    }
    vram[0x6010] = 0x80;
    rnr_hud_tile(&r,0,0,0x2001);
    CHECK(pixels[0] == UINT32_MAX && effects[0] == UINT16_MAX);
    CHECK(pixels[1] == green && effects[1] != UINT16_MAX);
    rnr_sprite(&r,-7,-7,8,0x40,0x31,4,0);
    CHECK(pixels[0] == UINT32_MAX && !owners[0]);
    rnr_sprite(&r,W-1,H-1,8,0x40,0x31,4,0);
    CHECK(owners[W*H-1] == 4);

    /* Another seat reuses the scratch area with an empty course. */
    layers(0,0);
    rnr_terrain(&r,0,0);
    CHECK(!r.visible[1] && !r.visible[2]);
    for (int i = 0; i < W*H; ++i) {
        CHECK(!owners[i] && effects[i] == UINT16_MAX && tiles[i] == UINT16_MAX);
        CHECK(pixels[i] == 0xff000000u && !r.depth[i]);
    }
    /* One packed map. Even the highest ID with both flips cannot collide
       with a driver. The HUD and other effects overwrite car identity. */
    r.effects = NULL;
    r.owners = NULL;
    layers(0,OVERLAY);
    rnr_terrain(&r,0,0);
    CHECK(tiles[1] == 0xc002 && tiles[0] == UINT16_MAX);
    for (int car = 1; car <= 4; ++car) {
        rnr_sprite(&r,0,0,8,0x40,0x31,car,0);
        CHECK(tiles[0] == UINT16_MAX - car);
    }
    rnr_hud_tile(&r,0,0,0x2001);
    CHECK(tiles[0] == UINT16_MAX && tiles[1] == UINT16_MAX - 4);
    rnr_sprite(&r,0,0,8,0x40,0x31,0,1);
    CHECK(tiles[1] == UINT16_MAX);
    /* Malformed references at both indirections must stay inside WRAM. */
    r.tiles = NULL;
    word(0x10000,0xffff);
    word(0x15dc0,0xffff);
    rnr_terrain(&r,0,0);
    CHECK(pixels[0] == 0xff000000u);
    rnr_sprite(&r,0,0,8,0x40,0x31,0,1);
    CHECK(pixels[0] == green);
}

int main(void) {
    r.width = W;
    r.height = H;
    r.output = pixels;
    r.tiles = tiles;
    r.owners = owners;
    r.effects = effects;
    terrain();
    worlds();
    overlays();
    return 0;
}
