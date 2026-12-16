#include "rnr_object_spawn.h"
#include <stdio.h>
#include <stdlib.h>

#define CHECK(cond) do { if (!(cond)) { \
    fprintf(stderr, "spawn line %d: %s\n", __LINE__, #cond); exit(EXIT_FAILURE); \
} } while (0)

int main(void) {
    for (int speed = -128; speed <= 127; ++speed) {
        uint8_t byte = (uint8_t)speed;
        CHECK(rnr_object_trail_velocity(byte,0) == (uint16_t)(speed*256/8 + speed*256/16));
        CHECK(rnr_object_trail_velocity(byte,1) == (uint16_t)(speed*256/16));
        const uint8_t car[] = {byte,0xff,0xff};
        RnrObjectOrigin moving = rnr_object_origin(car,2,0);
        CHECK(moving.fraction == byte*256 && moving.whole == 1);
        RnrObjectOrigin trail = rnr_object_origin(car,2,1);
        CHECK(trail.fraction == 0 && trail.whole == 1);
    }
    const uint8_t origin[] = {127,1,0};
    CHECK(rnr_object_origin(origin,(uint16_t)-2,0).whole == 65535);
    for (unsigned i=0; i<65536; ++i) {
        CHECK((uint16_t)(rnr_object_center_effect((uint16_t)i,0)+4) == i);
        CHECK((uint16_t)(rnr_object_center_effect((uint16_t)i,1)+8) == i);
    }
    puts("PASS fractional placement, signed trail velocity and effect centers");
    return 0;
}
