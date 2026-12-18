#ifndef RNR_INVENTORY_H
#define RNR_INVENTORY_H
#include "rnr_equipment.h"

/* The legacy wallet has eight tier bytes, even though the catalogue has
   grown. Only three distinct items can be installed. Use the first free
   counter from disjoint sets for Vulcan and Dynamite, even if both are
   installed. Use the same candidates in wallet and label order.
   Install all three codes before resolving a counter. */
static inline unsigned rnr_kit_index(const uint8_t *codes, unsigned stride,
                                     unsigned id, int labels) {
    if (id != RNR_MINIGUN && id != RNR_DYNAMITE) return id;
    static const unsigned vulcan[] = {1,3,4}, dynamite[] = {0,5,6};
    const unsigned *candidates = id == RNR_MINIGUN ? vulcan : dynamite;
    for (unsigned j = 0; j < 3; j++) {
        unsigned key = labels ? rnr_equip_label(candidates[j]) : candidates[j];
        unsigned i = 0;
        while (i < 3 && rnr_equip_decode(i,codes[i*stride]) != key) i++;
        if (i == 3) return key;
    }
    return 255; /* unreachable for a valid three-item kit containing this item */
}
static inline unsigned rnr_stock_index(const uint8_t *r, unsigned car, unsigned id) {
    return rnr_kit_index(r+0xe33+car,4,id,0);
}
static inline unsigned rnr_shop_index(const uint8_t *r, unsigned label) {
    return rnr_kit_index(r+0x2bd,1,label,1);
}
static inline unsigned rnr_charge_price_id(unsigned type) {
    if (type == RNR_DYNAMITE) return 0;
    return type == RNR_MINIGUN ? 1 : type;
}
#endif
