#include "rnr_navigation.h"
#include <stdio.h>
#include <stdlib.h>

#define CHECK(cond) do { if (!(cond)) { \
    fprintf(stderr, "navigation line %d: %s\n", __LINE__, #cond); exit(EXIT_FAILURE); \
} } while (0)

int main(void) {
    CHECK(rnr_heading_mode(1,20) == RNR_WAIT);
    CHECK(rnr_heading_mode(255,4) == RNR_WAIT);
    CHECK(rnr_heading_mode(0,20) == RNR_KEEP_HEADING);
    CHECK(rnr_heading_mode(0,21) == RNR_NEW_HEADING);
    CHECK(rnr_heading_index(0,255) == 4);
    CHECK(rnr_heading_index(12,21) == 127);
    const int steps[] = {8,1,-1,-8};
    const unsigned indices[] = {0,3,4,8};
    for (unsigned i = 0; i < 4; ++i) {
        uint8_t from = (uint8_t)(27 - steps[i]), to = (uint8_t)(27 + steps[i]);
        CHECK(rnr_heading_index(27,to) == indices[i]);
        RnrPath p = rnr_advance_path(12,from,27,20,255);
        CHECK(p.previous == from && p.current == 27 && p.next == to);
        p = rnr_advance_path(p.previous,p.current,27,20,from);
        CHECK(p.previous == from && p.next == to);
        p = rnr_advance_path(p.previous,p.current,to,4,13);
        CHECK(p.previous == 27 && p.current == to && p.next == 13);
    }
    CHECK(rnr_advance_path(0,8,0,20,0).next == 248);
    CHECK(rnr_advance_path(0,8,0,23,255).next == 255);
    puts("PASS timed headings, route transitions and four crossing approaches");
    return 0;
}
