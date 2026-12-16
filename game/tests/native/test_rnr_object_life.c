#include "rnr_object_life.h"
#include <stdio.h>
#include <stdlib.h>

#define CHECK(cond) do { if (!(cond)) { \
    fprintf(stderr,"object life line %d: %s\n",__LINE__,#cond); exit(EXIT_FAILURE); \
} } while (0)

static void pool_and_clocks(void) {
    for (unsigned i = 0; i <= 24; ++i) {
        CHECK(rnr_object_full((uint16_t)i,0) == (i == 24));
        CHECK(rnr_object_full((uint16_t)i,1) == (i >= 17));
    }
    for (unsigned i = 0; i <= 65535; ++i) {
        RnrObjectClock clock = rnr_object_clock((uint16_t)i);
        CHECK(clock.expired == (i == 0));
        CHECK(clock.clear_owner == (i == 30));
        CHECK(clock.split == (i == 20));
    }
}

static void effects(void) {
    const uint8_t flash[] = {192,196,200,196,192}, brief[] = {192,196,192};
    for (unsigned i = 0; i < 5; ++i) CHECK(rnr_object_flash(i,0) == flash[i]);
    for (unsigned i = 0; i < 3; ++i) {
        CHECK(rnr_object_flash(i,1) == brief[i]);
        CHECK(rnr_object_smoke(i) == 100+2*i);
    }
    uint16_t phase = 0;
    for (unsigned i = 0; i < 32; ++i) {
        CHECK(phase == 2*(i%8));
        phase = rnr_object_next_phase(phase);
        CHECK(rnr_object_debris_index((uint16_t)i) == 2*((i/4)%4));
    }
}

static void badges(void) {
    /* A change of place starts a fresh display only after the current
       display expires. A tie hides the marker until it resolves. */
    for (unsigned phase = 0; phase < 256; ++phase) {
        int pulse = phase == 0 || phase == 128;
        RnrObjectBadge idle = rnr_object_badge(1,0,(uint8_t)phase,0,1,1,1);
        CHECK(idle.eligible && idle.refresh == pulse && idle.visible == pulse);
        RnrObjectBadge changed = rnr_object_badge(1,0,(uint8_t)phase,0,2,1,1);
        CHECK(changed.eligible && changed.refresh && changed.visible);
        RnrObjectBadge pending = rnr_object_badge(1,0,(uint8_t)phase,7,2,1,1);
        CHECK(pending.eligible && pending.refresh == pulse && pending.visible);
        RnrObjectBadge tied = rnr_object_badge(1,0,(uint8_t)phase,7,2,1,2);
        CHECK(tied.eligible && tied.refresh == pulse && !tied.visible);
    }
    CHECK(!rnr_object_badge(0,0,0,1,1,0,1).eligible);
    CHECK(!rnr_object_badge(1,1,0,1,1,0,1).eligible);
}

int main(void) {
    pool_and_clocks();
    effects();
    badges();
    puts("PASS object pool limits, lifetime, effects and race-place markers");
    return 0;
}
