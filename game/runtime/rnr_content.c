#include <stddef.h>
#include <string.h>
#include "rnr_content.h"

static const RnrCourse courses[] = {
#include "../content/courses.inc"
};

const RnrCourse *rnr_extra_course(unsigned id) {
    if (id <= RNR_STOCK_LAST || id >= RNR_COURSE_SLOTS) return NULL;
    for (unsigned i = 0; i < sizeof courses / sizeof courses[0]; ++i)
        if (courses[i].id == id) return &courses[i];
    return NULL;
}

/* Derive each shape from its two connected edges. Horizontal edges must
   stay on one row. Matching edges would be a U-turn on the same square. */
static unsigned shape(unsigned prev, unsigned here, unsigned next) {
    int a = (int)prev - (int)here, b = (int)next - (int)here;
    if (a > b) { int swap = a; a = b; b = swap; }
    if ((!(here % 8) && (a == -1 || b == -1)) ||
        (here % 8 == 7 && (a == 1 || b == 1))) return 0;
    if (a == -8) return b == 8 ? 5 : b == 1 ? 9 : b == -1 ? 11 : 0;
    if (a == -1) return b == 1 ? 4 : b == 8 ? 8 : 0;
    return a == 1 && b == 8 ? 10 : 0;
}

int rnr_compile_course(const RnrCourse *c, RnrCourseLayout *out) {
    if (!c || !out || c->version != RNR_COURSE_VERSION || c->id <= RNR_STOCK_LAST ||
        !c->name || !*c->name || !c->laps || c->laps > 9 ||
        c->length < 16 || c->length > 64 || c->hill_count > 64 ||
        c->hazard_count > 64 || c->pickup_count > RNR_TRACK_MAX_PICKUPS) return 0;
    RnrCourseLayout layout = {0};
    uint8_t decorated[64] = {0};
    unsigned gate = 0;
    memset(layout.next, 255, sizeof layout.next);
    for (unsigned i = 0; i < 64; ++i) layout.cells[i][0] = 23;
    for (unsigned i = 0; i < c->length; ++i) {
        unsigned here = c->route[i], next = c->route[(i + 1) % c->length];
        unsigned prev = c->route[(i + c->length - 1) % c->length];
        if (here >= 64 || next >= 64 || layout.next[here] != 255) return 0;
        unsigned kind = shape(prev, here, next);
        if (!kind) return 0;
        if (i == 0) {
            if (kind > 5) return 0;
            kind += 17; /* grid on a horizontal or vertical straight */
            layout.start = (uint8_t)here;
            layout.offset = next < here ? 2 : 1;
        } else if (gate < 15 && here == c->checkpoints[gate]) {
            layout.checkpoints[gate++] = (uint8_t)here;
        }
        layout.cells[here][0] = (uint8_t)kind;
        layout.cells[here][2] = 3;
        layout.next[here] = (uint8_t)next;
    }
    if (gate != 15) return 0;
    layout.checkpoints[15] = 255;
    for (unsigned i = 0; i < c->hill_count; ++i) {
        unsigned cell = c->hills[i].cell;
        const uint8_t *h = c->hills[i].heights;
        if (cell >= 64 || decorated[cell] || layout.cells[cell][0] > 5 || h[0] || h[6]) return 0;
        for (unsigned j = 1; j < 7; ++j)
            if (h[j] > 4 || h[j] > h[j-1]+2 || h[j-1] > h[j]+2) return 0;
        memcpy(layout.cells[cell] + 3, h, 7);
        decorated[cell] = 1;
    }
    for (unsigned i = 0; i < c->hazard_count; ++i) {
        unsigned cell = c->hazards[i].cell;
        unsigned slot = c->hazards[i].slot, effect = c->hazards[i].effect;
        if (cell >= 64 || decorated[cell] || layout.cells[cell][0] > 5 ||
            !slot || slot > 3 || !effect || effect > 6) return 0;
        layout.cells[cell][14] = (uint8_t)slot;
        layout.cells[cell][15] = (uint8_t)effect;
        decorated[cell] = 1;
    }
    for (unsigned i = 0; i < c->pickup_count; ++i) {
        RnrTrackPickup p = c->pickups[i];
        if (p.x >= 383 || p.y >= 114 || p.kind > RNR_TRACK_REPAIR) return 0;
        for (unsigned j = 0; j < i; ++j) {
            RnrTrackPickup q = c->pickups[j];
            if (p.y == q.y && p.x <= q.x+1 && q.x <= p.x+1) return 0;
        }
    }
    *out = layout;
    return 1;
}

int rnr_install_course(const RnrCourse *course, uint8_t *ram) {
    RnrCourseLayout layout;
    if (!ram || !rnr_compile_course(course, &layout)) return 0;
    /* These are the outputs of course loading. Only the current race's
       working memory changes. There is no new entry in the stock table. */
    memcpy(ram + 0x1b00, layout.cells, sizeof layout.cells);
    memcpy(ram + 0xa99, layout.next, sizeof layout.next);
    memset(ram + 0xd75, 3, 64);
    memset(ram + 0x1f00, 2, 64);
    memcpy(ram + 0xdb5, layout.checkpoints, sizeof layout.checkpoints);
    ram[0x1f42] = layout.start;
    ram[0x1f43] = layout.offset;
    ram[0x1f40] = course->laps;
    ram[0x13bf] = course->id;
    return 1;
}
