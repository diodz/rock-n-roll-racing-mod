#ifndef RNR_PICKUP_H
#define RNR_PICKUP_H

#include <stdint.h>

/* Both halves of a pickup share the even tile number. */
enum {
    RNR_TILE_OIL = 0x3f6, RNR_TILE_HAZARD = 0x3f8, RNR_TILE_MONEY = 0x3fa,
    RNR_TILE_CHARGE = 0x3fc, RNR_TILE_REPAIR = 0x3fe
};

uint16_t rnr_pickup_x(uint16_t world);
uint16_t rnr_pickup_y(uint16_t world, uint16_t offset, uint8_t ground, int raised, int full);
/* Resolve the background strip at a sampled tile. The first three probes
   of a disabled car also see solid tiles in the foreground. */
int rnr_pickup_contact(const uint8_t *ram, uint16_t x, uint16_t y, int solid);
int rnr_pickup_kind(uint16_t tile, unsigned kind, unsigned half);
uint8_t rnr_pickup_slot(uint8_t type, uint8_t car);
uint8_t rnr_pickup_charge(uint8_t count);
uint8_t rnr_pickup_repair(uint8_t armor, unsigned fleet, const uint8_t *health);
uint8_t rnr_oil_heading(uint8_t heading, uint8_t direction);

/* The two halves of a packed decimal wallet are credited separately.
   The low half receives $1000, the high half receives only the carry. */
uint16_t rnr_pickup_credit(uint16_t current, unsigned high, unsigned carry_in, int *carry_out);

#endif
