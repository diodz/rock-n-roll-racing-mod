#ifndef RNR_SHOP_H
#define RNR_SHOP_H
#include "rnr_mods.h"
#include "rnr_shop_art.h"

enum { SHOP_PARTS=4, SHOP_DEALER=6, SHOP_GARAGE=10, SHOP_OPTIONS=22 };
/* Occupies the same checkpoint trailer as the driver card or a race.
   An accepted sale is already paid for throughout the claw animation. */
typedef struct RnrShop {
    uint32_t ticks, cash;
    uint16_t held;
    uint8_t mode, player, cursor, slot, paint, rival;
    uint8_t state, message, timer, animation;
} RnrShop;

int rnr_native_shop(int enabled);
int rnr_shop_active(void);
const RnrShop *rnr_shop(void);
void rnr_shop_reset(void);
void rnr_shop_inventory(JSV10_2Machine *m);
void rnr_shop_restore(const RnrShop *saved);
int rnr_shop_valid(const RnrShop *saved, const uint8_t *ram, const RnrMenus *u, unsigned count);
int rnr_shop_entering(const uint8_t *ram);
void rnr_shop_transition(JSV10_2Machine *m, const RnrMods *mods,
                         int entering, uint16_t a, uint16_t b);
int rnr_dealer_move(uint8_t *ram, const uint8_t *store, int left);
void rnr_shop_preview(uint8_t *ram, const RnrMenus *menus);
void rnr_shop_latch(const uint16_t held[4]);
int rnr_shop_input(JSV10_2Machine *m, const RnrMods *mods, uint16_t *a, uint16_t *b);
int rnr_shop_advance(JSV10_2Machine *m, int action);

/* Career and Versus share the same rail and motor in checkpointed WRAM. */
enum { RNR_CLAW_X=0x2c9, RNR_CAR_ROTATION=0xb33 };
void rnr_claw_init(uint8_t *r);
int rnr_claw_valid(const uint8_t *r, unsigned animation, int delivered);
int rnr_claw_step(uint8_t *r, unsigned ticks, uint8_t *animation);
int rnr_dealer_tick(JSV10_2Machine *m, int action);
RnrShopView rnr_dealer_view(const uint8_t *r);
unsigned rnr_shop_item(const uint8_t *store, unsigned player, unsigned model, unsigned slot);
void rnr_shop_labels(uint8_t *r, unsigned player);
int rnr_shop_kit_valid(const uint8_t *codes, unsigned stride);
unsigned rnr_part_index(const uint8_t *store, unsigned model, unsigned cursor);
unsigned rnr_part_kind(const uint8_t *store, unsigned index);
unsigned rnr_gear_label(const uint8_t *r, unsigned kind);
unsigned rnr_part_level(const uint8_t *r, unsigned kind);
unsigned rnr_upgrade_level(const uint8_t *r, unsigned player, unsigned kind);
unsigned rnr_part_limit(const uint8_t *r, unsigned player, unsigned kind);
unsigned rnr_part_price(const uint8_t *r, unsigned player, unsigned kind);
int rnr_parts_art(uint32_t *rgba, const uint8_t *store, const uint8_t *r);
int rnr_parts_view(uint32_t *rgba, const uint8_t *store, const uint8_t *r, const RnrShop *shop);
void rnr_parts_sprites(uint8_t *sprites, const uint8_t *store, const uint8_t *r);

#endif
