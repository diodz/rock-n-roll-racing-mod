#ifndef RNR_PAINT_H
#define RNR_PAINT_H

#include "rnr_fleet.h"
#include "rnr_library.h"
#include <string.h>

/* The dealer orders the five standard paints differently from their
   sprite palette IDs. Palette 1 is reserved for a computer opponent. */
enum { RNR_STOCK_PAINTS = 0x3d, RNR_PAINTS = 9 };
static inline int rnr_paint_available(unsigned model, unsigned paint) {
    return paint <= 9 && (rnr_model_paints(model) & (1u<<paint));
}

static inline unsigned rnr_paint_count(unsigned model) {
    unsigned count = 0;
    for (unsigned mask = rnr_model_paints(model); mask; mask &= mask-1) ++count;
    return count;
}

static inline unsigned rnr_paint_at(unsigned model, unsigned index) {
    static const uint8_t order[RNR_PAINTS] = {2,0,4,5,3,6,7,8,9};
    unsigned mask = rnr_model_paints(model);
    for (unsigned i=0; i<RNR_PAINTS; ++i)
        if ((mask & (1u<<order[i])) && !index--) return order[i];
    return 255;
}

/* White has no corresponding sprite palette in the store. Give players
   brighter versions of the three rival colors for readability as well.
   Keep these 5-bit channel values in sync with web/showroom.js. */
static const uint8_t rnr_paint_shades[4][6][3] = {
    {{31,24,15},{31,15,4},{31,10,0},{23,5,0},{13,2,0}},
    {{31,31,31},{26,27,30},{19,21,24},{12,14,17},{6,7,10}},
    {{26,16,31},{21,9,26},{16,5,21},{11,2,15},{6,0,8}},
    {{31,31,31},{29,30,31},{25,26,28},{18,19,21},{11,12,14}}
};

static inline void rnr_paint_rgb(uint8_t *out, const uint8_t *rgb) {
    unsigned c = rgb[0] | rgb[1]<<5 | rgb[2]<<10;
    out[0] = (uint8_t)c;
    out[1] = (uint8_t)(c>>8);
}

/* Copy only the six paint entries. The remaining ten belong to the body. */
static inline void rnr_paint_ramp(uint8_t *out, const uint8_t *store, unsigned paint, int player) {
    if (paint < 6 || (!player && paint < 9)) memcpy(out,RNR_TABLE(store,0x590d+32*paint),12);
    else {
        memcpy(out,RNR_TABLE(store,0x590d),2);
        for (unsigned i=0; i<5; ++i) rnr_paint_rgb(out+2+2*i,rnr_paint_shades[paint-6][i]);
    }
}

#endif
