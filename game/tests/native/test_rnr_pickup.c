#include "rnr_pickup.h"
#include <stdio.h>
#include <stdlib.h>

#define CHECK(cond) do { if (!(cond)) { \
    fprintf(stderr, "pickup line %d: %s\n", __LINE__, #cond); exit(EXIT_FAILURE); \
} } while (0)

static uint16_t bcd(unsigned n) {
    return (uint16_t)(n%10 + (n/10%10)*16 + (n/100%10)*256 + (n/1000%10)*4096);
}

static void credit(void) {
    for (unsigned n = 0; n < 10000; ++n) {
        int carry;
        unsigned low = rnr_pickup_credit(bcd(n),0,0,&carry);
        CHECK(low == bcd(n+1000));
        CHECK(carry == (n >= 9000));
        CHECK(carry == (low < 0x1000));
        for (unsigned c = 0; c <= 1; ++c) {
            CHECK(rnr_pickup_credit(bcd(n),1,c,&carry) == bcd(n+c));
            CHECK(carry == (n+c == 10000));
        }
    }
}

static void contacts(void) {
    static uint8_t r[0x20000];
    CHECK(rnr_pickup_x(0) == 60);
    CHECK(rnr_pickup_x((uint16_t)-240) == 0);
    CHECK(rnr_pickup_x((uint16_t)-241) == 8191);
    CHECK(rnr_pickup_y(64,16,8,0,1) == 41);
    CHECK(rnr_pickup_y(64,16,8,1,0) == 49);
    CHECK(!rnr_pickup_contact(r,384,114,1));
    CHECK(!rnr_pickup_contact(r,383,115,1));

    /* A cloned strip at the final cell, with a solid road underneath. */
    unsigned row = 192*114 + 2*95;
    r[0x10000+row+1] = 0x28;
    r[0x15dc0+0x2800+1] = 0x28;
    r[0x189c0+6] = 1;
    CHECK(!rnr_pickup_contact(r,383,114,0));
    CHECK(rnr_pickup_contact(r,383,114,1) == 1);
    for (unsigned kind = RNR_TILE_OIL; kind <= RNR_TILE_REPAIR; kind += 2) {
        for (unsigned half = 0; half < 2; ++half) {
            uint16_t tile = (uint16_t)(kind + half);
            CHECK(rnr_pickup_kind(tile,kind,half));
            CHECK(!rnr_pickup_kind(tile,kind,!half));
            uint8_t *p = r + 0x189c0 + 0x2800 + 6;
            p[0] = (uint8_t)tile;
            p[1] = 0x03;
            CHECK(!rnr_pickup_contact(r,383,114,0));
            p[1] = 0xe3;
            CHECK(rnr_pickup_contact(r,383,114,0) == 1);
            CHECK(!rnr_pickup_contact(r,382,114,0));
            p[0] = 0xf5;
            CHECK(!rnr_pickup_contact(r,383,114,0));
            CHECK(rnr_pickup_contact(r,383,114,1) == 1);
        }
    }
    r[0x15dc0+0x2800+1] = 0xff;
    CHECK(rnr_pickup_contact(r,383,114,0) == -1);
    r[0x10000+row+1] = 0xff;
    CHECK(rnr_pickup_contact(r,383,114,0) == -1);
}

int main(void) {
    contacts();
    credit();
    const uint8_t tuned[] = {4,6,9,14};
    for (unsigned i = 0; i < 4; ++i) {
        for (unsigned t = 0; t < 8; ++t)
            CHECK(rnr_pickup_slot((uint8_t)t,(uint8_t)i) == 4*t+i);
        CHECK(rnr_pickup_repair((uint8_t)i,0,NULL) == 6+2*i);
        CHECK(rnr_pickup_repair((uint8_t)i,0,tuned) == tuned[i]);
        CHECK(rnr_pickup_repair((uint8_t)i,12,tuned) == 12);
    }
    CHECK(rnr_pickup_repair(4,0,tuned) == 14);
    for (unsigned n = 0; n < 255; ++n)
        CHECK(rnr_pickup_charge((uint8_t)n) == (n < 7 ? n+1 : 7));
    CHECK(!rnr_pickup_charge(255));
    for (unsigned i = 0; i < 32; ++i) {
        CHECK(rnr_oil_heading((uint8_t)i,0) == ((i+31)&31));
        CHECK(rnr_oil_heading((uint8_t)i,2) == ((i+1)&31));
    }
    puts("PASS tile probes, packed rewards, charge, armor and oil steering");
    return 0;
}
