#ifndef RNR_GRAPPLE_H
#define RNR_GRAPPLE_H
#include <stdint.h>

enum { RNR_GRAPPLE_SOCKET = 253 };

/* Forged flukes, an amber collar and a trailing cable. The editor uses
   the same 16px silhouette and little-endian RGBA palette. */
static const uint32_t rnr_grapple_colors[] = {
    0x00000000, 0xff2b1611, 0xff674323, 0xffa77c39, 0xffdcc268,
    0xfffff0b2, 0xffffffff, 0xff1d44b7, 0xff2098ff, 0xff72f2ff
};
static const char rnr_grapple_rows[16][17] = {
    ".......11.......",
    "......1661......",
    ".....156541.....",
    "....15555421....",
    ".1....1531....1.",
    ".16...1531...61.",
    ".1651.1531.1561.",
    ".16421153112451.",
    "..156555555651..",
    "...1234444321...",
    ".....19871......",
    ".....18771......",
    ".....16541......",
    "....151.131.....",
    "..155445431.....",
    "1542111111......"
};

static inline uint32_t rnr_grapple_color(char p, unsigned light) {
    if (p == '.') return 0;
    uint32_t color = rnr_grapple_colors[p-'0'], rgb = 0xff000000;
    if (light == 15) return color;
    for (unsigned k = 0; k < 24; k += 8)
        rgb |= ((color >> k & 255) * light / 15) << k;
    return rgb;
}

static inline void rnr_grapple_draw(uint32_t *out, unsigned width, unsigned x, unsigned y, unsigned light) {
    if (x+16 > width || y > 208) return;
    for (unsigned j = 0; j < 16; ++j)
        for (unsigned i = 0; i < 16; ++i) {
            uint32_t color = rnr_grapple_color(rnr_grapple_rows[j][i],light);
            if (color) out[(y+j)*width+x+i] = color;
        }
}
#endif
