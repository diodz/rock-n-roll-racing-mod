#ifndef RNR_EQUIPMENT_H
#define RNR_EQUIPMENT_H

#include <stdint.h>

enum { RNR_MINIGUN = 8, RNR_DYNAMITE = 9, RNR_GRAPPLE = 10, RNR_INFERNO = 11, RNR_EQUIPMENT_COUNT = 12,
       RNR_FUEL = 20, RNR_FUEL_MAX = 7 * RNR_FUEL,
       RNR_MINIGUN_ROUNDS = 6, RNR_MINIGUN_MAX = 7 * RNR_MINIGUN_ROUNDS };

/* Preserve the original race RAM codes, including Nitro=0 and Jets=1 in
 * the third slot. Expanded items use their own IDs in every slot. */
static inline unsigned rnr_equip_encode(unsigned slot, unsigned type) {
    if (slot >= 3 || type >= RNR_EQUIPMENT_COUNT) return 255;
    return slot == 2 && type < 8 ? (type + 2) & 7u : type;
}

static inline unsigned rnr_equip_decode(unsigned slot, unsigned code) {
    if (slot >= 3 || code >= RNR_EQUIPMENT_COUNT) return 255;
    return slot == 2 && code < 8 ? (code + 6) & 7u : code;
}

static inline unsigned rnr_equip_label(unsigned type) {
    static const uint8_t labels[RNR_EQUIPMENT_COUNT] = {5,3,4,2,1,0,7,6,8,9,10,11};
    return type < RNR_EQUIPMENT_COUNT ? labels[type] : 255;
}

/* Keep garage upgrades in charges. In a live race one trigger uses one round. */
static inline uint8_t rnr_equip_ammo(unsigned type, uint8_t charges) {
    if (type == RNR_INFERNO) return charges < 7 ? (uint8_t)(charges * RNR_FUEL) : RNR_FUEL_MAX;
    if (type != RNR_MINIGUN) return charges;
    return charges < 7 ? (uint8_t)(charges * RNR_MINIGUN_ROUNDS) : RNR_MINIGUN_MAX;
}

/* Each item owns one upgrade level and one charge counter per car. */
static inline int rnr_equip_valid(const uint8_t *gear) {
    return gear[0] < RNR_EQUIPMENT_COUNT && gear[1] < RNR_EQUIPMENT_COUNT && gear[2] < RNR_EQUIPMENT_COUNT &&
           gear[0] != gear[1] && gear[1] != gear[2] && gear[0] != gear[2];
}

#endif
