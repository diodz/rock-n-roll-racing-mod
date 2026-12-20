#ifndef RNR_MENU_PIXELS_H
#define RNR_MENU_PIXELS_H

#include <stdint.h>
#include <string.h>

enum { RNR_MENU_WIDTH = 256, RNR_MENU_HEIGHT = 224, RNR_DIGIT_HEIGHT = 28 };

/* Trace the two new numerals once. The face and its six-pixel extrusion
   store shade indices so they follow the original lettering through fades. */
static void rnr_count_digit(uint8_t *shades, const uint8_t *points, int size) {
    /* Empty rows above and below the face make the edge test valid at y=0,27. */
    uint8_t rows[32 * (RNR_DIGIT_HEIGHT + 2)] = {0};
    uint8_t *face = rows + 32;
    for (int y = 0; y < RNR_DIGIT_HEIGHT; ++y) {
        for (int i = 0, j = size - 2; i < size; j = i, i += 2) {
            int x1 = points[i], y1 = points[i+1], x2 = points[j], y2 = points[j+1];
            if ((y1 > y) == (y2 > y)) continue;
            int edge = (int)(x1 + (x2-x1) * (y + 0.5 - y1) / (y2-y1) + 0.5);
            for (int x = 0; x < edge; ++x) face[32*y+x] ^= 1;
        }
    }
    for (int i = 0; i < 32 * RNR_DIGIT_HEIGHT; ++i) {
        if (!face[i]) continue;
        shades[i] = !face[i-1] || !face[i+1] || !face[i-32] || !face[i+32] ? 8 : 0;
        if (!face[i+1]) {
            int shade = 13 - (i >> 6);
            memset(shades+i+1, shade < 2 ? 2 : shade, 6);
        }
    }
}

static int rnr_count_rows(uint32_t *rgba, const uint32_t *source, unsigned choice, int locked, unsigned limit) {
    static const uint8_t three[] = {
        0,5, 6,0, 19,0, 24,4, 24,10, 20,13, 26,17, 26,23, 20,28,
        5,28, 0,23, 4,18, 9,22, 16,22, 18,20, 18,18, 15,16, 8,16, 8,11,
        15,11, 17,9, 17,7, 15,5, 9,5, 5,9
    };
    static const uint8_t four[] = {
        0,15, 13,0, 22,0, 22,15, 26,15, 26,21, 22,21, 22,24, 25,28,
        11,28, 14,24, 14,21, 0,21, 0,15, 8,15, 14,15, 14,8, 8,15
    };
    static uint8_t digits[2][32 * RNR_DIGIT_HEIGHT];
    static int ready;
    if (!ready) {
        rnr_count_digit(digits[0], three, sizeof three);
        rnr_count_digit(digits[1], four, sizeof four);
        ready = 1;
    }
    enum { W = RNR_MENU_WIDTH, H = RNR_DIGIT_HEIGHT };
    const uint32_t ink = source[0];
    const int cursor = source[7*W+48] != ink ? 0 : 40*W;
    const uint32_t gold[] = {
        ink, ink, source[31*W+95], source[29*W+95], source[27*W+93],
        source[11*W+109], source[14*W+109], source[25*W+101], source[22*W+101],
        source[18*W+101], source[15*W+101], source[13*W+101], source[11*W+101], source[9*W+101]
    };
    for (int i = 96*W; i < RNR_MENU_HEIGHT*W; ++i) rgba[i] = ink;
    for (unsigned i = 0; i < limit; ++i) {
        for (int y = 0; y < H; ++y) {
            uint32_t *row = rgba + (96 + 31*i + y)*W;
            const uint32_t *text = source + (y+2)*W;
            memcpy(row+96, text+96, 128 * sizeof *row);
            if (choice == i+1) memcpy(row+32, text+cursor+32, 32 * sizeof *row);
            if (i < 2) {
                /* Merge scanlines so thin outlines survive the 32 to 28 reduction. */
                const uint32_t *digit = source + 40*i*W + 64;
                const uint32_t *a = digit + (y*32/H)*W, *b = digit + (((y+1)*32-1)/H)*W;
                for (int x = 0; x < 32; ++x) row[64+x] = a[x] > b[x] ? a[x] : b[x];
            } else {
                for (int x = 0; x < 32; ++x) row[64+x] = gold[digits[i-2][32*y+x]];
            }
            if (choice != i+1) {
                for (int x = 64; x < 224; ++x) {
                    uint32_t c = row[x];
                    row[x] = c - (locked ? (c & 0xfefefe) >> 1 : (c & 0xfcfcfc) >> 2);
                }
            }
        }
    }
    return source[9*W+101] == 0xff00e7efu;
}

static void rnr_convert_pixels(uint32_t *dst, const uint32_t *src, int count) {
    for (int i = 0; i < count; ++i) {
        uint32_t c = src[i];
        dst[i] = (c & 0xff00ff00u) | ((c >> 16) & 255) | ((c & 255) << 16);
    }
}

/* Always leave the machine's raw frame intact for classic fallback and saves.
   Return whether the HD labels can be shown without covering a native fade. */
static inline int rnr_prepare_menu(uint32_t *rgba, const uint32_t *bgra, unsigned choice, int locked) {
    enum { W = RNR_MENU_WIDTH };
    if (choice < 1 || choice > 4) {
        rnr_convert_pixels(rgba, bgra, RNR_MENU_HEIGHT*W);
        return 0;
    }
    uint32_t source[72*W];
    rnr_convert_pixels(rgba, bgra, 96*W);
    rnr_convert_pixels(source, bgra+112*W, 72*W);
    return rnr_count_rows(rgba, source, choice, locked, 4);
}

#endif
