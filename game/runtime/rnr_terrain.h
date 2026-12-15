#ifndef RNR_TERRAIN_H
#define RNR_TERRAIN_H

#include <stdint.h>

/* Sampling happens in whole world pixels. The two indices address the
   same row table, including its off-course padding. */
uint8_t rnr_terrain_row_index(int16_t x, int16_t y);
uint8_t rnr_terrain_col_index(int16_t x, int16_t y);

typedef struct {
    uint8_t row, col, cell, tile, u, v, height;
    int8_t slope, speed;
} RnrTerrain;

/* grid is an 8 x 8 array of 16-byte cells. selectors supplies the 20
   height selectors for tiles 4..23. An invalid row leaves u and cell
   unused. An invalid column leaves cell at the beginning of its row. */
RnrTerrain rnr_terrain_sample(const uint8_t *grid, uint8_t row, uint8_t col,
                              const uint8_t *selectors, int16_t x, int16_t y,
                              int8_t vx, int8_t vy);
int8_t rnr_terrain_speed(uint8_t tile, int8_t slope, int8_t vx, int8_t vy);

#endif
