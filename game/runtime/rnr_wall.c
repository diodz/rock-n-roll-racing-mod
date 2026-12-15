#include "rnr_wall.h"

/* A bend has five normals. Comparing products avoids dividing near
   vertical, while retaining the integer ratio's exact boundaries. */
unsigned rnr_wall_arc(uint8_t x, uint8_t y) {
    unsigned rise = 30u * y;
    return (rise >= 6u*x) + (rise >= 20u*x) +
           (rise >= 45u*x) + (rise >= 150u*x);
}

static unsigned radius_squared(uint8_t x, uint8_t y) {
    /* The squared distance is a 16-bit sum in course coordinates. */
    return (uint16_t)(x*(unsigned)x + y*(unsigned)y);
}

int rnr_wall_inner(unsigned tile, uint8_t x, uint8_t y) {
    unsigned inner = tile == 10 ? 32 : 19;
    return radius_squared(x,y) < inner*inner;
}

static unsigned bend(unsigned tile, uint8_t x, uint8_t y) {
    unsigned r2 = radius_squared(x,y);
    if (tile <= 9) {
        if (rnr_wall_inner(tile,x,y)) return tile == 8 ? 9 : 8;
        if (r2 >= 176*176) return RNR_WALL_FALL;
        if (r2 < 154*154) return RNR_WALL_CLEAR;
        return (tile == 8 ? 4 : 5) + 2*rnr_wall_arc(x, y);
    }
    unsigned outer = tile == 10 ? 173 : 154;
    if (rnr_wall_inner(tile,x,y)) return tile == 10 ? 0 : 1;
    if (r2 < outer*outer) return RNR_WALL_CLEAR;
    /* These two orientations cross the boundary between rows 0 and 15. */
    static const uint8_t normals[2][5] = {{5,3,1,14,12}, {4,2,0,15,13}};
    return normals[tile-10][rnr_wall_arc(x, y)];
}

unsigned rnr_wall_junction(unsigned tile, uint8_t u, uint8_t v) {
    switch (tile) {
    case 12: case 17: return v >= 160;
    case 13: case 19: return u < 20;
    case 14: case 16: return u >= 160;
    case 15: case 18: return v < 20;
    default: return 0;
    }
}

unsigned rnr_wall_contact(unsigned tile, uint8_t u, uint8_t v, uint8_t x, uint8_t y,
                          uint8_t height, uint8_t floor_z) {
    if (height >= 128) return RNR_WALL_FALL;
    unsigned delta = (uint8_t)(height - floor_z);
    if (delta >= 19 && delta < 128) return RNR_WALL_CLEAR;
    switch (tile) {
    case 4: case 21:
        return v < 20 ? 12 : v >= 154 ? 13 : RNR_WALL_CLEAR;
    case 5: case 22:
        return u < 20 ? 5 : u >= 154 ? 4 : RNR_WALL_CLEAR;
    case 8: case 9: case 10: case 11:
        return bend(tile, x, y);
    case 12: case 17:
        if (v < 20) return 12;
        if (v >= 160) return u < 8 ? 9 : u >= 160 ? 0 : RNR_WALL_CLEAR;
        break;
    case 13: case 19:
        if (u >= 160) return 4;
        if (u < 20) return v < 20 ? 1 : v >= 176 ? 9 : RNR_WALL_CLEAR;
        break;
    case 14: case 16:
        if (u < 20) return 5;
        if (u >= 160) return v < 8 ? 8 : v >= 160 ? 0 : RNR_WALL_CLEAR;
        break;
    case 15: case 18:
        if (v >= 160) return 13;
        if (v < 20) return u < 20 ? 1 : u >= 176 ? 8 : RNR_WALL_CLEAR;
        break;
    case 20:
        if (u < 20) return v < 20 ? 1 : v >= 176 ? 9 : RNR_WALL_CLEAR;
        if (u >= 160) return v < 8 ? 8 : v >= 160 ? 0 : RNR_WALL_CLEAR;
        break;
    }
    return RNR_WALL_CLEAR;
}

/* The incoming sector uses the direction of travel, even when skidding
   sideways or reversing. Exact diagonals have their own sectors. */
unsigned rnr_wall_sector(int8_t vx, int8_t vy) {
    if (!vy) return vx < 0 ? 8 : 0;
    if (!vx) return vy < 0 ? 4 : 12;
    int x = vx < 0 ? -vx : vx, y = vy < 0 ? -vy : vy;
    unsigned angle = x > y ? 1 : x == y ? 2 : 3;
    if (vx < 0) angle = 8 - angle;
    return vy < 0 ? angle : 16 - angle;
}

uint8_t rnr_wall_speed(uint8_t magnitude, uint8_t factor) {
    unsigned speed = magnitude * (unsigned)factor / 256;
    return (uint8_t)(speed < 10 ? 10 : speed);
}

int8_t rnr_wall_component(uint8_t speed, int8_t coefficient) {
    /* Doubling wraps to a signed byte before multiplication. Extract
       the signed high byte, rounding negative fractions down. */
    int doubled = (int)((2u * speed + 128u) & 255u) - 128;
    int product = doubled * coefficient;
    return (int8_t)((product - (product < 0 ? 255 : 0)) / 256);
}
