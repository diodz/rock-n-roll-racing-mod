#ifndef RNR_RASTER_H
#define RNR_RASTER_H

#include <stdint.h>

/* One zero-initialized scratch area per renderer. No pointers or decoded
   tiles belong to the simulation, snapshots or rollback state. */
typedef struct {
    const uint8_t *ram, *vram;
    int width, height;
    uint32_t *output;
    uint16_t *tiles, *effects;
    uint8_t *owners;
    uint8_t visible[1024];

    uint8_t depth[342 * 224];
    uint32_t palette[256], spread[2][256], rows[2][1024 * 8];
    uint32_t terrain[128];
    const uint32_t *ground;
    uint8_t coverage[1024];
} RnrRaster;

/* A private replacement pack needs three maps. Family only needs tile ID,
   flips and the winning car. After resolving priority and color, reuse the
   unused bits so one 16-bit texture can represent the whole HD scene. */
static inline void rnr_overlay_cell(RnrRaster *r, int k, unsigned owner, unsigned effect) {
    if (!r->tiles) return;
    if (!r->owners) {
        r->tiles[k] = (uint16_t)(UINT16_MAX - owner);
        return;
    }
    r->tiles[k] = UINT16_MAX;
    r->owners[k] = (uint8_t)owner;
    r->effects[k] = (uint16_t)effect;
}

/* Prepare once for the whole frame from 128 KiB WRAM, 64 KiB VRAM and
   256 colors. Set target dimensions and output buffers for each camera,
   then draw terrain first. Pass all three maps, tiles only or none. */
void rnr_raster_prepare(RnrRaster *r, const uint8_t *ram, const uint8_t *vram,
                        const uint16_t *colors);
void rnr_raster_world(RnrRaster *r, unsigned world);
void rnr_raster_grade(RnrRaster *r, const uint8_t ramp[4][3], unsigned strength);
void rnr_terrain(RnrRaster *r, int left, int top);
void rnr_hud_tile(RnrRaster *r, int x, int y, unsigned cell);
void rnr_sprite(RnrRaster *r, int x, int y, int size, unsigned tile,
                unsigned attr, int owner, int fx);

#endif
