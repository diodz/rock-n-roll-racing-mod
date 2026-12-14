#include "rnr_content.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define CHECK(x) do { if (!(x)) { \
    fprintf(stderr, "course line %d: %s\n", __LINE__, #x); exit(EXIT_FAILURE); \
} } while (0)

static uint8_t ram[0x20000], before[sizeof ram];

static void reject(RnrCourse c) {
    RnrCourseLayout layout, untouched;
    memset(&layout, 0xa5, sizeof layout);
    untouched = layout;
    CHECK(!rnr_compile_course(&c, &layout));
    CHECK(!memcmp(&layout, &untouched, sizeof layout));
    CHECK(!rnr_install_course(&c, ram));
    CHECK(!memcmp(ram, before, sizeof ram));
}

int main(void) {
    for (unsigned i = 0; i <= 36; ++i) CHECK(!rnr_extra_course(i));
    CHECK(!rnr_extra_course(256) && !rnr_extra_course(256+37));
    for (unsigned i = 37; i <= 255; ++i) {
        const RnrCourse *course = rnr_extra_course(i);
        if (course) {
            RnrCourseLayout layout;
            CHECK(course->id == i && rnr_compile_course(course, &layout));
        }
    }
    const RnrCourse *c = rnr_extra_course(37);
    CHECK(c && c->laps == 3 && c->length == 36 && !strcmp(c->name, "Switchback 37"));
    memset(ram, 0xa5, sizeof ram);
    CHECK(rnr_install_course(c, ram));
    CHECK(ram[0x13bf] == 37 && ram[0x1f40] == 3 && ram[0x1f42] == 58 && ram[0x1f43] == 2);
    CHECK(ram[0x1f41] == 0xa5 && ram[0x1f44] == 0xa5);
    CHECK(ram[0x1b00 + 58*16] == 21 && ram[0x1b00 + 40*16 + 6] == 3);
    CHECK(ram[0x1b00 + 33*16 + 14] == 2 && ram[0x1b00 + 33*16 + 15] == 1);
    CHECK(!memcmp(ram + 0xdb5, c->checkpoints, 15) && ram[0xdc4] == 255);
    unsigned cell = ram[0x1f42], turns = 0;
    for (unsigned i = 0; i < c->length; ++i) {
        CHECK(cell == c->route[i]);
        unsigned kind = ram[0x1b00 + 16*cell];
        if (kind >= 8 && kind <= 11) ++turns;
        cell = ram[0xa99 + cell];
    }
    CHECK(cell == ram[0x1f42] && turns == 12);
    CHECK(ram[0xa99 + 36] == 255 && ram[0x1b00 + 36*16] == 23);
    memcpy(before, ram, sizeof ram);
    RnrCourse bad;
#define INVALID(edit) do { bad = *c; edit; reject(bad); } while (0)
    INVALID(bad.id = 36);
    INVALID(bad.version++);
    INVALID(bad.laps = 10);
    INVALID(bad.length = 65);
    INVALID(bad.route[1] = 64);
    INVALID(bad.route[1] = 58);
    INVALID(bad.route[35] = 51);
    INVALID(bad.checkpoints[4] = 57);
    INVALID(bad.hills[0].cell = 56);
    INVALID(bad.hills[0].heights[4] = 0);
    INVALID(bad.hazards[0].cell = 3);
    INVALID(bad.hazards[0].slot = 4);
    INVALID(bad.pickup_count = 33);
    INVALID(bad.pickups[0].x = 383);
    INVALID(bad.pickups[0] = bad.pickups[1]);
    return 0;
}
