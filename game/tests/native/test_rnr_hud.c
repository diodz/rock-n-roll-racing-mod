/* Test HUD drawing commands and the HD metadata without a cartridge or GPU. */
#include "rnr_hud.h"
#include "rnr_inventory.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define CHECK(cond) do { if (!(cond)) { \
    fprintf(stderr, "HUD line %d: %s\n", __LINE__, #cond); exit(EXIT_FAILURE); \
} } while (0)

static uint8_t ram[0x20000], vram[0x10000];
static uint32_t pixels[342 * 224];
static uint16_t tiles[342 * 224];
static RnrRaster raster;
static unsigned cells[112][342], dots[4], count;
static int32_t hud[RNR_HUD_WORDS];

void rnr_hud_tile(RnrRaster *r, int x, int y, unsigned cell) {
    CHECK(r == &raster && x >= 0 && x < r->width && y >= 0 && y < 112);
    cells[y][x] = cell;
}

void rnr_sprite(RnrRaster *r, int x, int y, int size, unsigned tile,
                unsigned attr, int owner, int fx) {
    CHECK(r == &raster && count < 4 && size == 16 && owner == 0 && fx == 0);
    CHECK(x == 0 && y == 0 && attr == 0);
    dots[count++] = tile;
}

static void draw(int car, int seats, int max_hp, int pickup) {
    memset(cells, 0, sizeof(cells));
    count = 0;
    rnr_hud(&raster, car, seats, 100, 82, max_hp, pickup, hud);
}

static void check_label(int x, int y, const char *text) {
    for (; *text; ++text, x += 8)
        CHECK(cells[y][x] == (*text == ' ' ? 0u : 0x2000u + (unsigned char)*text - 32u));
}

static void check_notices(int center) {
    for (int car = 0; car < 4; ++car) {
        if (car < 2) {
            int address = 0x7800 + 2 * (32 * (4 + 14 * car) + 11);
            ram[0x13c2 + 2 * car] = 45;
            vram[address] = (uint8_t)(1 + car);
            vram[address + 1] = 0x64;
        }
        draw(car, 4, -1, 0);
        CHECK(cells[32][center] == (car < 2 ? 0x6401u + car : 0u));
        draw(car, 4, -1, 0x3fa);
        check_label(center, 32, "MONEY POWERUP");
        draw(car, 4, -1, 0x3fc);
        check_label(center, 32, "CHARGE POWERUP");
        draw(car, 4, -1, 0x3fe);
        check_label(center, 32, "ARMOR POWERUP");
    }
    draw(3, 3, -1, 0x3fc);
    CHECK(cells[32][center] == 0);
    check_label(8, 76, "CPU");
}

static void check_driver(int extra) {
    const int32_t expected[] = {3, 255, 5, 9, 6, 1, 3, 0, 6, 2, 4, 1, 3};
    int center = 88 + extra / 2;
    ram[0xbef] = 42;
    ram[0xa45 + 3] = 9;
    ram[0xe37 + 3] = 2;
    ram[0xe91 + 3] = 6;
    ram[0xea9 + 3] = 1;
    ram[0xe99 + 3] = 5;
    ram[0xef1 + 3] = 3;
    ram[0xefd + 3] = 255;
    ram[0xedf + 3] = 5;
    ram[0xdfe + 3] = 2;
    draw(3, 4, 9, 0);
    CHECK(sizeof(expected) == sizeof(hud) && !memcmp(hud, expected, sizeof(hud)));
    CHECK(count == 3 && dots[0] == 3 && dots[1] == 1 && dots[2] == 0);
    CHECK(cells[8][8] == 0x2401);
    check_label(8, 76, "P4");
    check_label(116, 68, "P4");
    CHECK(cells[8][center] == 0x2040 && cells[8][center + 32] == 0x204c);
    CHECK(cells[8][center + 64] == 0x2044 && cells[16][center + 80] == 0x2013);
    check_label(192 + extra, 8, "LAPS");
    CHECK(cells[8][232 + extra] == 0x2013 && cells[16][208 + extra] == 0x2451);
    raster.height = 112;
    ram[0xedf + 3] = 4;
    draw(3, 4, -1, 0);
    CHECK(!cells[76][8] && hud[3] == 10 && cells[16][208 + extra] == 0x2c50);
    check_label(116, 68, "P4");
    raster.height = 224;
    ram[0xbef] = 0;
    ram[0xef1 + 3] = 0;
    ram[0xefd + 3] = 3;
    draw(3, 4, -1, 0);
    check_label(192 + extra, 8, "FINISH");
    check_label(204 + extra, 16, "4TH");
}

static void check_grapple(int extra) {
    /* Occupy the hook's usual counters with Jets and Slipsauce. The HUD
       displays X/Y/B while the wallet stores the codes in X/B/Y order. */
    int center = 88 + extra/2;
    ram[0xe33] = rnr_equip_encode(0,7);
    ram[0xe37] = rnr_equip_encode(1,2);
    ram[0xe3b] = rnr_equip_encode(2,RNR_GRAPPLE);
    CHECK(rnr_stock_index(ram,0,RNR_GRAPPLE) == 1);
    ram[0xead] = 4;
    ram[0xe99] = 10;
    ram[0xe95] = 7;
    raster.output = pixels;
    raster.tiles = tiles;
    draw(0,1,-1,0);
    CHECK(hud[4] == 4 && hud[5] == 7 && hud[6] == 5);
    CHECK(hud[7] == 7 && hud[8] == RNR_GRAPPLE && hud[9] == 2);
    CHECK(cells[16][center+48] == 0x2017);
    int tip = 9*raster.width + center+32+7;
    CHECK(pixels[tip] == 0xffffffff && raster.depth[tip] == 11 && tiles[tip] == UINT16_MAX);
}

int main(void) {
    raster.ram = ram;
    raster.vram = vram;
    raster.height = 224;
    for (int i = 0; i < 4; ++i) ram[0x13fa + 4 * i + 2] = (uint8_t)i;
    ram[0x13fa + 4 * 2 + 1] = 72;
    vram[0x7800 + 66] = 1;
    vram[0x7800 + 67] = 0x24;
    for (int extra = 0; extra <= 86; extra += 86) {
        raster.width = 256 + extra;
        check_notices(88 + extra / 2);
        check_driver(extra);
        check_grapple(extra);
    }
    ram[0x33b] = 1;
    draw(0, 1, -1, 0);
    CHECK(hud[12] == 1);
    check_label(8, 76, "P2");
    return 0;
}
