#ifndef RNR_INVENTORY_H
#define RNR_INVENTORY_H
#include "rnr_equipment.h"

/* The wallet has eight tier bytes for three installed items. Preserve the
   Vulcan and Dynamite mappings. The hook can borrow counter 1 only when
   both 7 and 2 are installed, leaving no slot for Vulcan. Install all
   three codes before resolving counters in wallet or label order. */
static inline unsigned rnr_kit_index(const uint8_t *codes, unsigned stride,
                                     unsigned id, int labels) {
    if (id < RNR_MINIGUN || id >= RNR_EQUIPMENT_COUNT) return id;
    /* Inferno claims the first unused wallet byte after all three older
       mappings. Search in stock order even when resolving a shop label. */
    if (id == RNR_INFERNO) {
        unsigned used = 0;
        for (unsigned i=0; i<3; ++i) {
            unsigned type = rnr_equip_decode(i,codes[i*stride]);
            if (type == id) continue;
            unsigned key = rnr_kit_index(codes,stride,type,labels);
            if (key < 8) used |= 1u << key;
        }
        for (unsigned i=0; i<8; ++i) {
            unsigned key = labels ? rnr_equip_label(i) : i;
            if (!(used & (1u << key))) return key;
        }
        return 255;
    }
    static const uint8_t counters[][3] = {
        {1,3,4}, /* Vulcan */
        {0,5,6}, /* Dynamite */
        {7,2,1}  /* Grappling Hook */
    };
    const uint8_t *candidates = counters[id - RNR_MINIGUN];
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
    if (type == RNR_INFERNO) return 4; /* Sundog Beam */
    if (type == RNR_GRAPPLE) return 3;
    if (type == RNR_DYNAMITE) return 0;
    return type == RNR_MINIGUN ? 1 : type;
}
#endif
