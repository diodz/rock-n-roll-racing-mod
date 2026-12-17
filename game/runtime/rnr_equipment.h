#ifndef RNR_EQUIPMENT_H
#define RNR_EQUIPMENT_H

#include <stdint.h>

/* Preserve the original race RAM codes, including Nitro=0 and Jets=1 in
 * the third slot. Dealer records, charge counters and events use item IDs. */
static inline unsigned rnr_equip_encode(unsigned slot, unsigned type) {
    if (slot >= 3 || type >= 8) return 255;
    return slot == 2 ? (type + 2) & 7u : type;
}

static inline unsigned rnr_equip_decode(unsigned slot, unsigned code) {
    if (slot >= 3 || code >= 8) return 255;
    return slot == 2 ? (code + 6) & 7u : code;
}

static inline unsigned rnr_equip_label(unsigned type) {
    static const uint8_t labels[8] = {5,3,4,2,1,0,7,6};
    return type < 8 ? labels[type] : 255;
}

/* Each item owns one upgrade level and one charge counter per car. */
static inline int rnr_equip_valid(const uint8_t *gear) {
    return gear[0] < 8 && gear[1] < 8 && gear[2] < 8 &&
           gear[0] != gear[1] && gear[1] != gear[2] && gear[0] != gear[2];
}

#endif
