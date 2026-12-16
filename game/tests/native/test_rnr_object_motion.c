#include "rnr_object_motion.h"
#include <stdio.h>
#include <stdlib.h>

#define CHECK(cond) do { if (!(cond)) { \
    fprintf(stderr, "object motion line %d: %s\n", __LINE__, #cond); exit(EXIT_FAILURE); \
} } while (0)

static void coordinates(void) {
    const uint32_t positions[] = {0,1,0x7fff,0x8000,0xffff,0x10000,0x7fffff,0x800000,0xffffff};
    for (unsigned n = 0; n < sizeof positions / sizeof *positions; ++n) {
        uint32_t pos = positions[n];
        for (int speed = -32768; speed < 32768; ++speed) {
            uint16_t v = (uint16_t)speed;
            uint32_t expected = (uint32_t)((int)pos + speed + 0x1000000) % 0x1000000;
            CHECK(rnr_object_coordinate(pos,v) == expected);
            /* Resume after just the low 16 bits have been written. */
            uint16_t low = (uint16_t)((uint16_t)expected - v);
            CHECK(rnr_object_coordinate((pos & 0xff0000) | low,v) == expected);
        }
    }
}

static void tracking(void) {
    CHECK(rnr_object_track(12,0,0,0) == 0);
    CHECK(rnr_object_track(0,0,0,0) == 0x100);
    CHECK(rnr_object_track(0,0,0x0a00,0) == 0x0a00);
    CHECK(rnr_object_track(0,0,0x0a00,1) == 0x0500);
    CHECK(rnr_object_track(60,0,0xf600,0) == 0xf600);
    CHECK(rnr_object_track(60,0,0xf600,1) == 0xfb00);
    CHECK(rnr_object_track(13,0,0xffff,0) == 0xff00);
    CHECK(rnr_object_track(11,0,0x1ff,0) == 0x100);
    CHECK(rnr_object_track(13,0,0x100,0) == 0);
    CHECK(rnr_object_track(0,0xffff,0x0400,1) == 0x500);
    /* High-byte overflow in the steering adjustment precedes limiting. */
    CHECK(rnr_object_track(0,512,0x7f00,0) == 0xf600);
    CHECK(rnr_object_track(512,0,0x8000,1) == 0x500);
}

static void elevation(void) {
    RnrObjectHeight z = rnr_object_elevate(0x7fff,1);
    CHECK(z.clamped && !z.height);
    z = rnr_object_elevate(1,0xffff);
    CHECK(!z.clamped && !z.height);
    z = rnr_object_elevate(0,0xffff);
    CHECK(z.clamped && !z.height);
    z = rnr_object_elevate(0xffff,2);
    CHECK(!z.clamped && z.height == 1);
    for (int floor = 0; floor <= 255; ++floor) {
        for (int descent = 5; descent <= 10; descent += 5) {
            for (int height = 0; height <= 300; ++height) {
                z = rnr_object_clearance((uint16_t)height,(uint16_t)floor,(uint16_t)(descent+1));
                int clamp = height-descent <= floor;
                CHECK(z.clamped == clamp);
                CHECK(z.height == (clamp ? floor+1 : height-descent));
            }
        }
    }
}

static void debris(void) {
    CHECK(rnr_object_contact(4,3,1) == RNR_OBJECT_AIR);
    CHECK(rnr_object_contact(3,3,0) == RNR_OBJECT_BOUNCE);
    CHECK(rnr_object_contact(2,3,0) == RNR_OBJECT_BOUNCE);
    CHECK(rnr_object_contact(3,3,1) == RNR_OBJECT_REST);
    CHECK(rnr_object_contact(0,3,255) == RNR_OBJECT_REST);
    CHECK(rnr_object_bounce(0) == 0);
    CHECK(rnr_object_bounce(1) == 0x7fff);
    CHECK(rnr_object_bounce(0xfff1) == 7);
    CHECK(rnr_object_bounce(0x8000) == 0x4000);
    CHECK(rnr_object_gravity(1) == 0xffff);
    CHECK(rnr_object_gravity(0x8000) == 0x7ffe);

    uint16_t height = 1, velocity = 16;
    unsigned bounces = 0;
    for (int tick = 1; tick <= 32; ++tick) {
        height = rnr_object_elevate(height,velocity).height;
        switch (rnr_object_contact(height,0,(uint16_t)bounces)) {
        case RNR_OBJECT_AIR:
            velocity = rnr_object_gravity(velocity);
            break;
        case RNR_OBJECT_BOUNCE:
            ++bounces;
            CHECK(tick == 18 && height == 0);
            velocity = rnr_object_bounce(velocity);
            CHECK(velocity == 9);
            break;
        case RNR_OBJECT_REST:
            CHECK(tick == 28 && bounces == 1);
            return;
        }
    }
    CHECK(0);
}

int main(void) {
    coordinates();
    tracking();
    elevation();
    debris();
    puts("PASS object coordinates, tracking, terrain clearance and single bounce");
    return 0;
}
