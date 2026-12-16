#ifndef RNR_SHOP_ART_H
#define RNR_SHOP_ART_H

#include <stdint.h>

enum {
    RNR_SHOP_NORMAL, RNR_SHOP_NO_MONEY, RNR_SHOP_NO_WHEELS,
    RNR_SHOP_PAINT_TAKEN, RNR_SHOP_OWNED, RNR_SHOP_SUCCESS
};

typedef struct {
    uint8_t player, slot, cursor, brightness;
    uint8_t models[3], paints[3];
    unsigned frame, cash, cost, text_id, animation, banner, versus;
} RnrShopView;

int rnr_shop_art(uint32_t *rgba, const uint8_t *store, const RnrShopView *view);
void rnr_shop_sprites(const RnrShopView *view, uint8_t *sprites);

/* All screen coordinates and dimensions are pixels. The caller owns the
   256x224 index buffer and 512-byte little-endian palette. */
int rnr_shop_scene(const uint8_t *store, unsigned map, unsigned colors,
                   uint8_t *screen, uint8_t *palette);
/* Draw the requested priority of a 32x32 map, or both when negative. */
int rnr_shop_layer(uint8_t *screen, const uint8_t *tiles, unsigned bytes,
                   const uint8_t *map, int priority);
void rnr_shop_tile(uint8_t *screen, const uint8_t *sheet, unsigned columns,
                   unsigned tile, int x, int y, unsigned size, unsigned bank, int flip);
void rnr_shop_label(uint8_t *screen, int x, unsigned y, unsigned bank, const char *text);
const char *rnr_shop_text(const uint8_t *store, unsigned id);
void rnr_shop_money(char out[16], unsigned dollars);
void rnr_shop_rgba(uint32_t *rgba, const uint8_t *screen, const uint8_t *palette, unsigned brightness);

#endif
