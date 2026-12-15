/* Synthetic road profiles and boundary positions, with no game data. */
#include "rnr_terrain.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define CHECK(cond) do { if (!(cond)) { \
    fprintf(stderr, "terrain line %d: %s\n", __LINE__, #cond); exit(EXIT_FAILURE); \
} } while (0)

static uint8_t grid[64*16];
static uint8_t selectors[20];

static uint8_t lookup(uint8_t index) {
    return (uint8_t)(index >= 12 && index < 36 ? (index - 12)/3 : 9);
}

static RnrTerrain sample(int16_t x, int16_t y) {
    return rnr_terrain_sample(grid, lookup(rnr_terrain_row_index(x,y)),
                              lookup(rnr_terrain_col_index(x,y)), selectors,
                              x, y, 13, -5);
}

static void coordinates(void) {
    RnrTerrain road = sample(48,176);
    CHECK(road.row == 7 && road.col == 2 && road.cell == 58);
    CHECK(road.u == 110 && road.v == 97);
    CHECK(sample(945,0).v == 0 && sample(945,0).row == 1);
    CHECK(sample(946,0).v == 191 && sample(946,0).row == 0);
    CHECK(sample(97,0).u == 191 && sample(97,0).col == 0);
    /* Same signed sum of 97, with carry from adding opposite signs. */
    CHECK(sample(-1,49).u == 0 && sample(-1,49).col == 1);
    CHECK(sample(99,-1).u == 0 && sample(99,-1).col == 1);
    CHECK(rnr_terrain_row_index(1905,0) == 0);
    CHECK(rnr_terrain_row_index(1906,0) == 255);
    CHECK(rnr_terrain_row_index(-1167,0) == 48);
    CHECK(rnr_terrain_col_index(-862,0) == 0);
    CHECK(rnr_terrain_col_index(-863,0) == 255);
    CHECK(rnr_terrain_col_index(2210,0) == 48);

    road = sample(1138,0);
    CHECK(road.row == 9 && road.tile == 23 && road.v == 63);
    road = sample(-95,0);
    CHECK(road.row == 6 && road.col == 9 && road.cell == 48);
    CHECK(road.tile == 23 && road.v == 80 && road.u == 63);
}

static void cells(void) {
    uint8_t *cell = grid + 16*58;
    cell[3] = 4;
    cell[5] = 2;
    cell[15] = 1;
    selectors[8-4] = 3;
    selectors[20-4] = 5;
    selectors[6-4] = 15;
    for (int i = 0; i < 256; ++i) {
        cell[0] = (uint8_t)i;
        RnrTerrain road = sample(48,176);
        CHECK(road.tile == (i == 8 || i == 20 || i == 6 ? i : 23));
        CHECK(road.height == (i == 8 ? 32 : i == 20 ? 16 : i == 6 ? 8 : 0));
        CHECK(road.slope == 0 && road.speed == 0);
    }
    cell[0] = 8;
    selectors[8-4] = 255;
    CHECK(sample(48,176).tile == 23);
}

static void profiles(void) {
    static const uint8_t levels[] = {1,2,4,4,3,1,1};
    selectors[0] = 16;
    selectors[1] = 17;
    for (int tile = 4; tile <= 5; ++tile) {
        for (unsigned i = 0; i < 64; ++i) {
            grid[16*i] = (uint8_t)tile;
            memcpy(grid + 16*i + 3, levels, sizeof levels);
        }
        for (int d = 0; d < 192; ++d) {
            int16_t x = (int16_t)(d + (tile == 4 ? 10 : 74));
            RnrTerrain road = sample(x,140);
            int section = d / 32;
            int slope = levels[section+1] - levels[section];
            int height = 8*levels[section] + slope*(d % 32)/4;
            CHECK(road.tile == tile);
            CHECK((tile == 4 ? road.u : 191 - road.v) == d);
            CHECK(road.slope == slope && road.height == height);
            CHECK(road.speed == (tile == 4 ? 1 : 4)*slope);
        }
    }
}

static void speeds(void) {
    CHECK(rnr_terrain_speed(4,1,3,3) == 0);
    CHECK(rnr_terrain_speed(4,-1,-1,-1) == 2);
    CHECK(rnr_terrain_speed(5,2,3,1) == -2);
    CHECK(rnr_terrain_speed(5,1,0,-128) == -32);
    CHECK(rnr_terrain_speed(4,-2,-128,-128) == -128);
    CHECK(rnr_terrain_speed(4,2,127,127) == 124);
}

int main(void) {
    coordinates();
    cells();
    profiles();
    speeds();
    puts("PASS road coordinates, terrain profiles and vertical speed");
    return 0;
}
