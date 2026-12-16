#include "rnr_finish.h"
#include "rnr_physics_check.h"
#include <stdio.h>
#include <stdlib.h>

#define CHECK(cond) do { if (!(cond)) { \
    fprintf(stderr, "finish line %d: %s\n", __LINE__, #cond); exit(EXIT_FAILURE); \
} } while (0)

int main(void) {
    for (unsigned n = 0; n <= 4; ++n) {
        CHECK(rnr_finish_drivers(0,n) == 0);
        CHECK(rnr_finish_drivers(1,n) == 1);
        CHECK(rnr_finish_drivers(2,n) == (n < 2 ? 2 : n));
        for (unsigned pending = 0; pending < 16; ++pending) {
            uint8_t laps[4];
            for (unsigned i = 0; i < 4; ++i) laps[i] = pending & (1u << i) ? 255 : 0;
            CHECK(rnr_finish_ready(n,laps,0) == (n && !(pending & ((1u << n)-1))));
            CHECK(rnr_finish_ready(n,laps,8) == !(pending & ((1u << n)-1)));
            for (unsigned alive = 0; alive < 16; ++alive) {
                uint8_t first = 0;
                for (unsigned i = 0; i < 4; ++i)
                    first = rnr_finish_mask(first,i,laps[i],(uint8_t)(alive & (1u << i)));
                CHECK(first == (alive & ~pending));
            }
        }
    }
    /* The interrupt may have serviced an event between its read and
       the branch, or raised one that belongs to the next pass. */
    static JSV10_2Machine m;
    m.cpu.pc = 0x9a7b;
    for (unsigned pending = 0; pending <= 255; ++pending) {
        m.cpu.a = (uint16_t)(0xab00 | pending);
        m.cpu.p = JS_P_M | JS_P_X | JS_P_C | (pending ? JS_P_Z : 0);
        m.wram[0x1ae6] = pending ? 0 : 8;
        rnr_finish_before_step(&m,NULL);
        CHECK(m.cpu.p == (JS_P_M | JS_P_X | JS_P_C | (pending ? 0 : JS_P_Z)));
        CHECK(m.cpu.a == (0xab00 | pending));
        CHECK(m.wram[0x1ae6] == (pending ? 0 : 8));
    }
    CHECK(rnr_retired_rank(1) == 3);
    CHECK(rnr_retired_rank(2) == 2);
    CHECK(rnr_retired_rank(0) == 2);
    return 0;
}
