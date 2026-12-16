#include "rnr_terrain.h"

/* The road axes are diagonals in world space. The column calculation
   feeds the carry of the unsigned 16-bit sum into the origin offset. */
static uint16_t axis_u(int16_t x, int16_t y) {
    uint32_t sum = (uint32_t)(uint16_t)(2*y) + (uint16_t)x;
    return (uint16_t)(sum + 94 + (sum >> 16));
}

static uint16_t axis_v(int16_t x, int16_t y) {
    return (uint16_t)(2*y - x + 1137);
}

uint8_t rnr_terrain_row_index(int16_t x, int16_t y) {
    return (uint8_t)(12 + (axis_v(x,y) >> 6));
}

uint8_t rnr_terrain_col_index(int16_t x, int16_t y) {
    return (uint8_t)(12 + (axis_u(x,y) >> 6));
}

static int8_t signed_byte(int value) {
    return (int8_t)((int)(((unsigned)value + 128u) & 255u) - 128);
}

static int quarter(int value) {
    return (value - (value < 0 ? 3 : 0)) / 4;
}

int8_t rnr_terrain_speed(uint8_t tile, int8_t slope, int8_t vx, int8_t vy) {
    /* Round both projections down separately. The reverse diagonal
       negates Y at byte width before rounding, including -128. */
    int y = tile == 4 ? vy : signed_byte(-vy);
    return signed_byte((quarter(vx) + quarter(y)) * slope);
}

RnrTerrain rnr_terrain_sample(const uint8_t *grid, uint8_t row, uint8_t col,
                              const uint8_t *selectors, int16_t x, int16_t y,
                              int8_t vx, int8_t vy) {
    RnrTerrain road = {.row = row, .col = col, .tile = 23};
    /* A sideways exit can still cross the stripe on the final row. */
    road.u = (uint8_t)(axis_u(x,y) - 192*col);
    road.v = (uint8_t)(axis_v(x,y) - 192*row);
    if (row >= 8) return road;
    road.cell = (uint8_t)(8*row);
    if (col >= 8) return road;
    road.cell += col;
    const uint8_t *cell = grid + 16*road.cell;
    uint8_t tile = cell[0];
    if (tile < 4 || tile > 23) return road;
    uint8_t selector = selectors[tile-4];
    if (!selector || selector > 17) return road;
    road.tile = tile;
    if (selector < 16) {
        road.height = (uint8_t)(cell[selector] * 8);
        return road;
    }

    /* A straight has seven samples, one every 32 pixels. Decreasing
       slopes negate the truncated rise, so a small drop stays level. */
    uint8_t along = selector == 16 ? road.u : (uint8_t)(191 - road.v);
    unsigned segment = 3 + along/32;
    uint8_t base = cell[segment];
    road.slope = signed_byte(cell[segment+1] - base);
    int distance = along % 32;
    int rise = 0;
    if (road.slope == 1) rise = distance / 4;
    else if (road.slope == 2) rise = distance / 2;
    else if (road.slope == -1) rise = -(distance / 4);
    else if (road.slope) rise = -(distance / 2);
    /* The last of three byte shifts supplies a carry to the addition.
       It vanishes for the standard course levels 0..4. */
    road.height = (uint8_t)(8*base + rise + ((base >> 5) & 1));
    road.speed = rnr_terrain_speed(tile, road.slope, vx, vy);
    return road;
}
