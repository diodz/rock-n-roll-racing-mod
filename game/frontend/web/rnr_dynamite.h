#ifndef RNR_DYNAMITE_H
#define RNR_DYNAMITE_H
#include <stdint.h>

enum { RNR_DYNAMITE_SOCKET = 254 };

/* Same little-endian RGBA palette and silhouette as web/dynamite.js. */
static const uint32_t rnr_dynamite_colors[] = {
    0x00000000, 0xff20121e, 0xff280e9f, 0xff2232ef, 0xff777bff,
    0xff553347, 0xffaf968c, 0xffefeedc, 0xff1cacff, 0xffc1ffff
};
static const char rnr_dynamite_rows[16][17] = {
    ".........8..8..8",
    "..........8898..",
    ".......111899988",
    "......16771898..",
    ".....16111..8.8.",
    "..1114841111....",
    ".144134431441...",
    ".1431433214321..",
    ".1431433214321..",
    ".1677667766651..",
    ".1556556555511..",
    ".1431433214321..",
    ".1431433214321..",
    ".1321433213221..",
    "..11133221111...",
    ".....1111......."
};

static inline uint32_t rnr_dynamite_color(char p, unsigned light) {
    if (p == '.') return 0;
    uint32_t color = rnr_dynamite_colors[p-'0'], rgb = 0xff000000;
    if (light == 15) return color;
    for (unsigned k = 0; k < 24; k += 8)
        rgb |= ((color >> k & 255) * light / 15) << k;
    return rgb;
}

static inline void rnr_dynamite_draw(uint32_t *out, unsigned width, unsigned x, unsigned y, unsigned light) {
    if (x+16 > width || y > 208) return;
    for (unsigned j = 0; j < 16; ++j)
        for (unsigned i = 0; i < 16; ++i) {
            uint32_t color = rnr_dynamite_color(rnr_dynamite_rows[j][i],light);
            if (color) out[(y+j)*width+x+i] = color;
        }
}
#endif
