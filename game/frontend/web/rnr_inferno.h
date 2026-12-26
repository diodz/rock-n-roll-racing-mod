#ifndef RNR_INFERNO_H
#define RNR_INFERNO_H
#include <stdint.h>

enum { RNR_INFERNO_SOCKET = 252 };

/* Match the editor's 16px nozzle and flame. */
static const uint32_t rnr_inferno_colors[] = {
    0x00000000, 0xff24122a, 0xff18288d, 0xff1f31e9, 0xff126cff, 0xff27caff, 0xffc1ffff, 0xff745445, 0xffddac86, 0xffffffff
};
static const char rnr_inferno_rows[16][17] = {
    "..........3.....",
    ".........43..3..",
    "........453.43..",
    ".....3.4553353..",
    ".....334565543..",
    "....23456665432.",
    "....34566665543.",
    "....2456665543..",
    "....1345654432..",
    "...1813453321...",
    "..198812211.....",
    ".1789981........",
    "17717881........",
    "1817171.........",
    "17111...........",
    "11.............."
};

static inline uint32_t rnr_inferno_color(char p, unsigned light) {
    if (p == '.') return 0;
    uint32_t color = rnr_inferno_colors[p-'0'], rgb = 0xff000000;
    if (light == 15) return color;
    for (unsigned k = 0; k < 24; k += 8)
        rgb |= ((color >> k & 255) * light / 15) << k;
    return rgb;
}

static inline void rnr_inferno_draw(uint32_t *out, unsigned width, unsigned x, unsigned y, unsigned light) {
    if (x+16 > width || y > 208) return;
    for (unsigned j = 0; j < 16; ++j)
        for (unsigned i = 0; i < 16; ++i) {
            uint32_t color = rnr_inferno_color(rnr_inferno_rows[j][i],light);
            if (color) out[(y+j)*width+x+i] = color;
        }
}
#endif
