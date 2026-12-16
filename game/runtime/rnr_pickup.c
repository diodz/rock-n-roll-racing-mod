#include "rnr_pickup.h"

uint16_t rnr_pickup_x(uint16_t world) {
    return (uint16_t)(2u * world + 480u) >> 3;
}

uint16_t rnr_pickup_y(uint16_t world, uint16_t offset, uint8_t ground, int raised, int full) {
    return (uint16_t)(world + offset - ground + (raised ? 8 : 0) + (full ? 0 : 56) + 256) >> 3;
}

static uint16_t word(const uint8_t *p) {
    return (uint16_t)(p[0] | (unsigned)p[1] << 8);
}

/* Each entry in a live row selects a four-tile strip, including any
   private copy with a newly placed pickup or a half already cleared. */
static int sample(const uint8_t *r, unsigned row, unsigned x) {
    unsigned ref = word(r + row);
    if (ref > 0x1fffe - 0x15dc0) return -1;
    unsigned offset = word(r + 0x15dc0 + ref) + 2*(x & 3);
    if (offset > 0x1fffe - 0x189c0) return -1;
    return word(r + 0x189c0 + offset);
}

int rnr_pickup_contact(const uint8_t *r, uint16_t x, uint16_t y, int solid) {
    if (x >= 384 || y >= 115) return 0;
    unsigned row = 192u * y + 2u * (x >> 2);
    int tile = sample(r,0x10000 + row,x);
    if (tile < 0) return -1;
    if (tile & 0x2000) {
        unsigned id = tile & 0x3ff;
        return id >= RNR_TILE_OIL || (solid && id);
    }
    if (!solid) return 0;
    tile = sample(r,0x3500 + row,x);
    return tile < 0 ? -1 : !!(tile & 0x3ff);
}

int rnr_pickup_kind(uint16_t tile, unsigned kind, unsigned half) {
    return tile == kind + half;
}

uint8_t rnr_pickup_slot(uint8_t type, uint8_t car) {
    /* The second shift feeds its carry directly to the index addition. */
    return (uint8_t)(4u * type + car + ((type >> 6) & 1));
}

uint8_t rnr_pickup_charge(uint8_t count) {
    uint8_t next = (uint8_t)(count + 1);
    return next < 8 ? next : 7;
}

uint8_t rnr_pickup_repair(uint8_t armor, unsigned fleet, const uint8_t *health) {
    if (fleet) return (uint8_t)fleet;
    if (health && armor < 4) return health[armor];
    return (uint8_t)(6 + 2 * armor);
}

uint8_t rnr_oil_heading(uint8_t heading, uint8_t direction) {
    return (uint8_t)((heading + direction - 1u) & 31);
}

uint16_t rnr_pickup_credit(uint16_t current, unsigned high, unsigned carry_in, int *carry_out) {
    unsigned result = 0;
    for (unsigned shift = 0; shift < 16; shift += 4) {
        unsigned digit = ((current >> shift) & 15u) + carry_in + (!high && shift == 12);
        carry_in = digit >= 10;
        if (carry_in) digit -= 10;
        result |= digit << shift;
    }
    *carry_out = (int)carry_in;
    return (uint16_t)result;
}
