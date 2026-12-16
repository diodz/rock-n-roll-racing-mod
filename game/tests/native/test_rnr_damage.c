#include "rnr_damage.h"
#include <stdio.h>
#include <stdlib.h>

#define CHECK(cond) do { if (!(cond)) { \
    fprintf(stderr, "damage line %d: %s\n", __LINE__, #cond); exit(EXIT_FAILURE); \
} } while (0)

static void contacts(void) {
    uint8_t first = rnr_damage_hit(6,1).raw;
    CHECK(first == 5);
    CHECK(rnr_damage_hit(first,1).raw == 4);
    /* Both decrements reach memory, even when the first one reached zero.
       The later sweep clamps 0xff without another subtraction. */
    first = rnr_damage_hit(1,1).raw;
    CHECK(first == 0);
    uint8_t second = rnr_damage_hit(first,1).raw;
    CHECK(second == 255);
    RnrDamage swept = rnr_damage_hit(second,0);
    CHECK(swept.hp == 0 && swept.underflow && swept.wreck);
    CHECK(!rnr_damage_hit(127,0).underflow);
    CHECK(rnr_damage_hit(128,0).underflow);
}

static void impacts(void) {
    RnrDamage terrain = rnr_damage_hit(1,RNR_TERRAIN_DAMAGE);
    CHECK(!terrain.underflow && !terrain.hp && terrain.wreck);
    RnrDamage hazard = rnr_damage_hit(1,RNR_HAZARD_DAMAGE);
    CHECK(hazard.underflow && !hazard.hp && hazard.wreck);
    hazard = rnr_damage_hit(3,RNR_HAZARD_DAMAGE);
    CHECK(!hazard.underflow && hazard.hp == 1 && !hazard.wreck);
    for (int hp = 0; hp < 256; ++hp) {
        for (int amount = 0; amount < 256; ++amount) {
            RnrDamage hit = rnr_damage_hit((uint8_t)hp,(uint8_t)amount);
            int expected = hp - amount;
            if (expected < -128) expected += 256;
            if (expected > 127) expected -= 256;
            CHECK(hit.raw == (uint8_t)expected);
            CHECK(hit.underflow == (expected < 0));
            CHECK(hit.hp == (expected < 0 ? 0 : expected));
            CHECK(hit.wreck == (expected <= 0));
        }
    }
    CHECK(rnr_damage_lift(0) == 10 && rnr_damage_lift(248) == 2);
    CHECK(rnr_damage_heading(32,0) == 0);
    CHECK(rnr_damage_heading(29,2) == 31);
    CHECK(rnr_damage_heading(31,2) == 1);
}

int main(void) {
    contacts();
    impacts();
    CHECK(!rnr_damage_wreck(0,6));
    CHECK(rnr_damage_wreck(0,0));
    CHECK(rnr_damage_wreck(1,6));
    CHECK(rnr_damage_wreck(255,0));
    uint8_t cue = 0;
    for (unsigned i = 1; i <= 12; ++i) {
        cue = rnr_damage_next_cue(cue);
        CHECK(cue == i % 4);
    }
    puts("damage: contact sweep, impacts and wrecks passed");
    return 0;
}
