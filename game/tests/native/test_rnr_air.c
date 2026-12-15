/* Standalone tests for launch, airborne motion and the end-of-tick clamp. */
#include "rnr_air.h"
#include <stdio.h>
#include <stdlib.h>

#define CHECK(cond) do { if (!(cond)) { \
    fprintf(stderr, "air line %d: %s\n", __LINE__, #cond); exit(EXIT_FAILURE); \
} } while (0)

static void takeoff(void) {
    CHECK(!rnr_air_takeoff(4, 12));
    CHECK(rnr_air_takeoff(4, 13));
    CHECK(!rnr_air_takeoff(248, 0));
    CHECK(rnr_air_takeoff(247, 0));
    CHECK(rnr_air_launch_height(12, 8) == 12);
    CHECK(rnr_air_launch_height(8, 12) == 12);
    CHECK(rnr_air_launch_height(128, 127) == 128);
    CHECK(RNR_AIR_LAUNCH_FRACTION == 255);

    for (unsigned slope = 0; slope < 256; ++slope) {
        for (unsigned v = 0; v < 256; ++v) {
            unsigned gap = (v - slope) & 255;
            CHECK(rnr_air_takeoff((uint8_t)slope, (uint8_t)v) == (gap >= 9 && gap <= 136));
        }
    }
}

static void flight(void) {
    static const uint16_t heights[] = {
        0x0eff, 0x107f, 0x117f, 0x11ff, 0x11ff, 0x117f, 0x107f, 0x0eff, 0x0cff, 0x0a7f
    };
    uint16_t z = (uint16_t)(rnr_air_launch_height(8, 12) * 256 + RNR_AIR_LAUNCH_FRACTION);
    uint8_t v = 16;
    for (unsigned i = 0; i < sizeof heights / sizeof heights[0]; ++i) {
        z = rnr_air_integrate(z, v);
        v = rnr_air_gravity(v, 4);
        CHECK(z == heights[i]);
        CHECK(rnr_air_clamp(v) == 12 - 4 * (int)i);
    }
    /* Carry, borrow, height wrap, and a launch impulse above the limit. */
    CHECK(rnr_air_integrate(0x12ff, 1) == 0x131f);
    CHECK(rnr_air_integrate(0x1300, 255) == 0x12e0);
    CHECK(rnr_air_integrate(0xffff, 1) == 0x001f);
    CHECK(rnr_air_integrate(0, 255) == 0xffe0);
    CHECK(rnr_air_integrate(0, 100) == 0x0c80);
    CHECK(rnr_air_gravity(100, 3) == 97);
    CHECK(rnr_air_clamp(97) == 32);
    CHECK(rnr_air_clamp(rnr_air_gravity(224, 1)) == -32);
}

static void all_speeds(void) {
    for (unsigned speed = 0; speed < 256; ++speed) {
        uint8_t v = (uint8_t)speed;
        unsigned whole = (speed >> 3) | (speed >= 128 ? 224u : 0u);
        unsigned fraction = (speed & 7) * 32;
        CHECK(rnr_air_delta(v) == whole * 256 + fraction);
        int expected = speed < 33 ? (int)speed : speed < 128 ? 32 :
                       speed < 224 ? -32 : (int)speed - 256;
        CHECK(rnr_air_clamp(v) == expected);
        for (unsigned low = 0; low < 256; ++low) {
            unsigned sum = low + fraction;
            unsigned z = rnr_air_integrate((uint16_t)(0x8000 + low), v);
            CHECK((z & 255) == (sum & 255));
            CHECK((z >> 8) == ((128 + whole + (sum >= 256)) & 255));
            CHECK(rnr_air_gravity(v, (uint8_t)low) == ((speed + 256 - low) & 255));
        }
    }
}

int main(void) {
    takeoff();
    flight();
    all_speeds();
    return 0;
}
