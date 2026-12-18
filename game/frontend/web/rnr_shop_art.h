#ifndef RNR_SHOP_ART_H
#define RNR_SHOP_ART_H

#include <stdint.h>

enum {
    RNR_SHOP_NORMAL, RNR_SHOP_NO_MONEY, RNR_SHOP_NO_WHEELS,
    RNR_SHOP_PAINT_TAKEN, RNR_SHOP_OWNED, RNR_SHOP_SUCCESS
};

typedef struct {
    uint8_t player, slot, cursor, brightness;
    uint8_t models[4], paints[4];
    uint8_t claw_x, rotation, planet, four;
    unsigned frame, cash, cost, text_id, animation, banner, versus;
} RnrShopView;

enum { RNR_CLAW_DELIVERY = 72, RNR_CLAW_EXIT = 254 };
/* These three positions are part of the recorded motor timeline. */
static const uint8_t rnr_claw_rail[] = {82,140,196};

void rnr_shop_layout(RnrShopView *view, const uint8_t *store);
int rnr_shop_art(uint32_t *rgba, const uint8_t *store, RnrShopView *view);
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
