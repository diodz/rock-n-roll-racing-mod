#ifndef RNR_RESOURCE_H
#define RNR_RESOURCE_H

#include "rnr_library.h"

static inline unsigned rnr_resource_word(const uint8_t *p) {
    return p[0] | (unsigned)p[1] << 8;
}

/* Decode a directory entry in the verified store. Limit lookups to the
   terrain and menu resources used here, including the next offset. The
   4 KiB LZSS history starts at zero and permits overlapping copies. */
static inline unsigned rnr_resource(const uint8_t *store, unsigned id, uint8_t *out, unsigned capacity) {
    if (!store || !out || (id > 0x6f && id != 0x73 && id != 0x74 && id != 0x84 &&
                           (id < 0x7a || id > 0x7f) && (id < 0x8a || id > 0x90))) return 0;
    const uint8_t *base = RNR_TABLE(store, 0x98000);
    const uint8_t *entry = base + 4*id;
    unsigned begin = rnr_resource_word(entry) + 0x8000*rnr_resource_word(entry+2);
    unsigned end = rnr_resource_word(entry+4) + 0x8000*rnr_resource_word(entry+6);
    if (begin + 2 >= end || end > 0xfd9a3 - 0x98000) return 0;
    unsigned length = rnr_resource_word(base + begin), pos = begin + 2, n = 0;
    if (!length || length > capacity) return 0;
    while (n < length) {
        if (pos == end) return 0;
        unsigned flags = base[pos++];
        for (unsigned bit = 1; bit <= 128 && n < length; bit <<= 1) {
            if (flags & bit) {
                if (pos == end) return 0;
                out[n++] = base[pos++];
            } else {
                if (pos + 2 > end) return 0;
                unsigned pair = rnr_resource_word(base + pos);
                pos += 2;
                unsigned distance = ((n - pair - 1) & 4095) + 1;
                unsigned count = 3 + (pair >> 12);
                if (n + count > length) return 0;
                while (count--) {
                    out[n] = n < distance ? 0 : out[n-distance];
                    ++n;
                }
            }
        }
    }
    return pos == end ? n : 0;
}

#endif
