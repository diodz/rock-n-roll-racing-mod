/* No game image or graphics context needed. Exercise the exact draw list
   consumed by the browser, including a pause and the rewind boundary. */
#include "rnr_light.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define CHECK(cond) do { if (!(cond)) { \
    fprintf(stderr, "lighting line %d: %s\n", __LINE__, #cond); exit(EXIT_FAILURE); \
} } while (0)

enum { SHADOW, BRAKE, BOOST, HIT, SPARK, DIM_SPARK, SMOKE, EXHAUST, DUST };
static float list[RNR_LIGHT_FLOATS+1], copy[RNR_LIGHT_FLOATS];
static int32_t cars[4*12];
static int size;

static int draws(int kind) {
    int n = 0;
    for (int i = 4; i < size; i += 6) {
        if (list[i] == (float)kind) ++n;
    }
    return n;
}

static void view(int seat, int frame, int flags, int planet, int track, int count) {
    list[RNR_LIGHT_FLOATS] = -1;
    size = rnr_light_prepare(list, seat, frame, flags, planet, track, 100, 80, count, cars);
    CHECK(list[RNR_LIGHT_FLOATS] == -1);
    CHECK(size >= 0 && size <= RNR_LIGHT_FLOATS);
    if (!size) return;
    CHECK((size-4)%6 == 0 && list[3] == (float)flags);
    for (int i = 4; i < size; i += 6) {
        CHECK(list[i] >= (float)SHADOW && list[i] <= (float)(DUST+5));
        CHECK(list[i+5] > 0 && list[i+5] <= 1);
    }
}

int main(void) {
    const int full = RNR_LIGHT_ON | RNR_LIGHT_HIGH;
    rnr_light_reset();
    CHECK(!rnr_light_prepare(NULL, 0, 0, full, 0, 0, 0, 0, 1, cars));
    CHECK(!rnr_light_prepare(list, 0, 0, full, 0, 0, 0, 0, 1, NULL));
    view(-1, 0, full, 0, 0, 1); CHECK(!size);
    view(4, 0, full, 0, 0, 1); CHECK(!size);
    view(0, 0, full, 0, 0, 5); CHECK(!size);
    view(0, 0, full, 0, 0, -1); CHECK(!size);
    cars[0] = -1;
    view(0, 0, full, 99, 0, 1);
    CHECK(size == 4 && list[0] == 1 && list[1] == 1 && list[2] == 1);
    cars[0] = 3; cars[8] = 6; cars[9] = 10;
    view(2, 0, full, 2, 1, 1);
    CHECK(list[0] == .97f && list[1] == 1.045f && list[2] == 1.007f);
    CHECK(size == 10 && draws(SHADOW) == 1 && list[5] == 25.5f && list[6] == 42 && list[7] == 17);
    cars[1] = 6; cars[2] = 10; cars[9] = 0; cars[10] = 1;
    view(2, 1, full, 2, 1, 1);
    CHECK(draws(BOOST) == 1);
    cars[1] = 8; cars[8] = 2;
    view(2, 2, full, 2, 1, 1);
    CHECK(draws(BRAKE) == 1 && draws(HIT) == 1 && draws(SPARK) == 11 && draws(EXHAUST) == 1);
    int saved = size;
    memcpy(copy, list, (size_t)saved * sizeof(float));
    view(1, 2, full, 2, 1, 1);
    CHECK(size == 10); /* Another seat has no trails yet. */
    view(2, 2, full, 2, 1, 1);
    CHECK(size == saved && !memcmp(list, copy, (size_t)saved * sizeof(float)));
    cars[1] += 2; cars[8] = 1; cars[10] = 0;
    view(2, 3, RNR_LIGHT_ON | RNR_LIGHT_REDUCE_FLASH, 2, 1, 1);
    CHECK(!draws(HIT) && draws(DIM_SPARK) == 5 && draws(SMOKE) == 1);
    cars[1] += 2;
    view(2, 4, full | RNR_LIGHT_REDUCE_MOTION, 2, 1, 1);
    CHECK(size == 22 && draws(BRAKE) == 1 && draws(HIT) == 1);
    view(2, 4, RNR_LIGHT_ON | RNR_LIGHT_LOW, 2, 1, 1);
    CHECK(size == 10);
    view(2, 4, 0, 2, 1, 1); CHECK(!size);
    view(2, 5, full, 2, 1, 1); CHECK(size == 10);
    cars[1] += 3;
    view(2, 6, full, 2, 1, 1);
    CHECK(draws(DUST+2) == 1 && draws(SMOKE) == 1);
    view(2, 7, full, 2, 1, 0); CHECK(size == 16);
    view(2, 5, full, 2, 1, 0); CHECK(size == 4);

    /* Four simultaneous impacts per frame must stay within the fixed list,
       even when all 96 particles from the previous frame are still alive. */
    rnr_light_reset();
    for (int i = 0; i < 10; ++i) {
        for (int j = 0; j < 4; ++j) {
            cars[j*12] = j;
            cars[j*12+1] = 2*i;
            cars[j*12+8] = 12-i;
            cars[j*12+10] = 1;
        }
        view(0, i, full, 5, 1, 4);
        CHECK(draws(SHADOW) == 4);
    }
    view(0, 9, full, 5, 1, 0); CHECK(size == 4+6*RNR_LIGHT_PARTICLES);
    view(0, 9, full, 5, 2, 0); CHECK(size == 4);
    puts("Race lighting controls, trails, camera isolation, bounded output and resets passed.");
    return 0;
}
