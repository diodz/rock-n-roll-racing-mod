#ifndef RNR_VULCAN_H
#define RNR_VULCAN_H
#include <stdint.h>

static inline void rnr_vulcan_draw(uint32_t *out, unsigned width, unsigned x, unsigned y, unsigned light) {
    static const char rows[16][17] = {
        "................",
        "................",
        "....1121........",
        "...156651.......",
        "..1577762111111.",
        ".145455667777761",
        "1532343213333351",
        "1621234566666761",
        "1532343213333351",
        ".145455666777761",
        "..1566652111111.",
        "...122321.......",
        "...143231.......",
        "...13211........",
        "....11..........",
        "................"
    };
    static const uint32_t colors[] = {0x00000000, 0xff211324, 0xff422332, 0xff795a56, 0xff196ff7, 0xff9e9690, 0xffded8d1, 0xffecfbff};
    if (x+16 > width || y > 208) return;
    for (unsigned j = 0; j < 16; j++)
        for (unsigned i = 0; i < 16; i++) {
            if (rows[j][i] == '.') continue;
            uint32_t c = colors[rows[j][i]-'0'];
            uint32_t rgb = 0xff000000;
            for (unsigned k = 0; k < 24; k += 8)
                rgb |= ((c >> k & 255) * light / 15) << k;
            out[(y+j)*width+x+i] = rgb;
        }
}
static inline void rnr_vulcan_icon(uint32_t *out, unsigned x, unsigned y, unsigned light) {
    rnr_vulcan_draw(out,256,x,y,light);
}
#endif
