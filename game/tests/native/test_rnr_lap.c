/* Checkpoint ordering and lap boundaries with synthetic courses. */
#include "rnr_lap.h"
#include <stdio.h>
#include <stdlib.h>

#define CHECK(cond) do { if (!(cond)) { \
    fprintf(stderr, "lap line %d: %s\n", __LINE__, #cond); exit(EXIT_FAILURE); \
} } while (0)

static void checkpoints(void) {
    RnrGate g = rnr_lap_gate(0,58,58,59);
    CHECK(g.cursor == 1 && g.credit == 1 && !g.sentinel);
    g = rnr_lap_gate(3,59,58,59);
    CHECK(g.cursor == 5 && g.credit == 2 && !g.sentinel);
    g = rnr_lap_gate(3,60,58,59);
    CHECK(g.cursor == 3 && !g.credit && !g.sentinel);
    g = rnr_lap_gate(10,58,58,58);
    CHECK(g.cursor == 11 && g.credit == 1);
    /* Starting beyond a jet shortcut must not credit its skipped gates twice. */
    g = rnr_lap_gate(9,7,7,15);
    CHECK(g.cursor == 10 && g.credit == 1);
    g = rnr_lap_gate(13,59,58,59);
    CHECK(g.cursor == 15 && g.credit == 2 && !g.sentinel);
    g = rnr_lap_gate(14,58,58,255);
    CHECK(g.cursor == 15 && g.credit == 1 && !g.sentinel);
    g = rnr_lap_gate(14,59,58,255);
    CHECK(g.cursor == 15 && !g.credit && g.sentinel);
    g = rnr_lap_gate(7,255,255,58);
    CHECK(g.cursor == 15 && !g.credit && g.sentinel);
    g = rnr_lap_gate(15,58,58,255);
    CHECK(g.cursor == 15 && !g.credit && !g.sentinel);
}

static void wrong_way(void) {
    static const uint8_t markers[] = {15,8,7,6,255};
    static const uint8_t short_course[] = {12,3,128,31,255};
    CHECK(rnr_lap_wrong_way(0,markers,sizeof markers) == 3);
    CHECK(rnr_lap_wrong_way(1,markers,sizeof markers) == 3);
    CHECK(rnr_lap_wrong_way(2,markers,sizeof markers) == 0);
    CHECK(rnr_lap_wrong_way(4,markers,sizeof markers) == 2);
    CHECK(rnr_lap_wrong_way(0,short_course,sizeof short_course) == 1);
    CHECK(rnr_lap_wrong_way(0,markers,0) == 255);
    CHECK(rnr_lap_wrong_way(1,markers,2) == 1);
    CHECK(rnr_reverse_marker(0,markers,sizeof markers) == 3);
    CHECK(rnr_reverse_marker(3,markers,sizeof markers) == 2);
    CHECK(rnr_reverse_marker(128,markers,sizeof markers) == 127);
    CHECK(rnr_reverse_marker(255,short_course,sizeof short_course) == 1);
    CHECK(rnr_reverse_warning(1,0));
    CHECK(!rnr_reverse_warning(0,0));
    CHECK(!rnr_reverse_warning(5,1));
    CHECK(!rnr_reverse_warning(5,256));
    CHECK(!rnr_lap_gate(1,2,128,31).sentinel);
}

static void finish(void) {
    CHECK(rnr_lap_line(14,21,100,100) == RNR_LINE_WAIT);
    CHECK(rnr_lap_line(15,20,100,60) == RNR_LINE_OTHER);
    CHECK(rnr_lap_line(15,23,100,60) == RNR_LINE_OTHER);
    for (int p = 0; p < 256; ++p) {
        RnrLine x = rnr_lap_line(15,21,(uint8_t)p,255);
        RnrLine y = rnr_lap_line(15,22,255,(uint8_t)p);
        CHECK(x == (p < 79 ? RNR_LINE_EARLY : p <= 134 ? RNR_LINE_CROSS : RNR_LINE_LATE));
        CHECK(y == (p < 41 ? RNR_LINE_EARLY : p <= 96 ? RNR_LINE_CROSS : RNR_LINE_LATE));
        CHECK(rnr_lap_elapsed((uint8_t)p) == p + (p < 128));
    }
    CHECK(rnr_lap_remaining(2) == 1);
    CHECK(rnr_lap_remaining(1) == 0);
    CHECK(rnr_lap_remaining(0) == 0);
}

int main(void) {
    checkpoints();
    wrong_way();
    finish();
    puts("PASS checkpoint credit, wrong-way markers, elapsed time and finish lines");
    return 0;
}
