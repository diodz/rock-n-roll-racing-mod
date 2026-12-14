/* Seeded course scenery. Layer positions are word indices. Pointers and
   displacements in bank 92 are byte addresses, including the flip bit. */
#include "rnr_track.h"
#include <string.h>

enum { COLS = 96, ROWS = 115, WORDS = COLS * ROWS };

static unsigned pair(const uint8_t *s) {
    return (unsigned)s[0] | ((unsigned)s[1] << 8);
}

unsigned rnr_track_random(uint8_t seed[10]) {
    /* The second addition reads the low byte written by the first one.
       The increment wraps before the carry-producing addition. */
    unsigned low = ((pair(seed) + 1u) & 0xffffu) + pair(seed + 3);
    seed[6] = (uint8_t)low;
    seed[7] = (uint8_t)(low >> 8);
    unsigned high = pair(seed + 2) + pair(seed + 5) + (low >> 16);
    seed[8] = (uint8_t)high;
    seed[9] = (uint8_t)(high >> 8);
    memmove(seed, seed + 3, 6);
    return pair(seed + 1);
}

/* Rejection sampling preserves the stream position for later placements. */
static int choose(uint8_t *seed, unsigned mask, unsigned first, unsigned stop,
                  unsigned *out) {
    if (first >= stop || first > mask) return 0;
    for (unsigned i = 0; i < 4096; ++i) {
        unsigned value = rnr_track_random(seed) & mask;
        if (value >= first && value < stop) {
            *out = value;
            return 1;
        }
    }
    return 0;
}

static int location(RnrTrack *m, uint8_t *seed, unsigned w, unsigned h,
                    unsigned *pos) {
    unsigned x, y;
    if (!w || !h || w >= COLS || h >= ROWS ||
        !choose(seed, 0xfe, 0, 2 * (ROWS - h), &y) ||
        !choose(seed, 0xfe, 0, 2 * (COLS - w), &x)) return 0;
    unsigned row = rnr_track_word(m, 0x907e + y);
    if (m->failed || row != y * COLS) return 0;
    *pos = (row + x) / 2;
    return 1;
}

static int fits(const uint16_t *layer, unsigned pos, unsigned w, unsigned h,
                unsigned required) {
    if (pos >= WORDS || w > COLS - pos % COLS || h > ROWS - pos / COLS) return 0;
    for (unsigned y = 0; y < h; ++y)
        for (unsigned x = 0; x < w; ++x)
            if (layer[pos + y * COLS + x] != required) return 0;
    return 1;
}

static int draw(RnrTrack *m, unsigned pos, unsigned record, int orient) {
    if (m->failed || pos >= WORDS) return 0;
    unsigned flip = orient ? m->back[pos] & 2u : 0;
    if (flip && !(rnr_track_word(m, record + 4) & 2)) return !m->failed;
    return rnr_track_stamp(m, 2 * pos, record, flip);
}

static void clean(RnrTrack *m) {
    for (unsigned i = 0; i < WORDS; ++i) {
        m->back[i] &= 0xbffe;
        m->front[i] &= 0xbffe;
    }
}

enum Placement { EMPTY, ROAD_MARKER, FALLING, BOTH_EMPTY, BOTH_ORIENTED };

static int scatter(RnrTrack *m, uint8_t *seed, unsigned table, enum Placement rule) {
    unsigned budget = 8192;
    for (unsigned entry = 0; entry < 64; ++entry, table += 4) {
        unsigned record = rnr_track_word(m, table);
        if (!record) return !m->failed;
        unsigned w = rnr_track_word(m, record);
        unsigned h = rnr_track_word(m, record + 2);
        unsigned count = rnr_track_word(m, table + 2);
        if (m->failed || !count || count > budget) return 0;
        budget -= count;
        for (unsigned i = 0; i < count; ++i) {
            unsigned pos;
            if (!location(m, seed, w, h, &pos)) return 0;
            if (rule == ROAD_MARKER) {
                if (m->front[pos] & 0x4000)
                    m->front[pos] = rnr_track_word(m, record + 6);
                continue;
            }
            if (rule == FALLING) {
                /* Find the next open row, then apply one bit of vertical jitter. */
                unsigned end = (ROWS - h) * COLS;
                while (pos < end && (m->back[pos] & 0xfffd)) pos += COLS;
                if (pos >= end) continue;
                pos += (rnr_track_random(seed) & 1) * COLS;
                if (pos >= end) continue;
            }
            int orient = rule == FALLING || rule == BOTH_ORIENTED;
            if (!fits(m->back, pos, w, h, orient ? m->back[pos] & 2u : 0)) continue;
            if ((rule == BOTH_EMPTY || rule == BOTH_ORIENTED) &&
                !fits(m->front, pos, w, h, 0)) continue;
            if (!draw(m, pos, record, orient)) return 0;
        }
    }
    return 0;
}

static int stacks(RnrTrack *m, uint8_t *seed, unsigned table) {
    /* One clearance test for the whole stack, then a list of stamps. */
    unsigned budget = 8192;
    for (unsigned entry = 0; entry < 64; ++entry) {
        unsigned w = rnr_track_word(m, table);
        if (!w) return !m->failed;
        unsigned h = rnr_track_word(m, table + 2);
        unsigned count = rnr_track_word(m, table + 4);
        unsigned step = rnr_track_word(m, table + 6);
        unsigned n = rnr_track_word(m, table + 8);
        if (m->failed || !n || n > ROWS || !count || count * n > budget ||
            !step || step & 1) return 0;
        budget -= count * n;
        for (unsigned i = 0; i < count; ++i) {
            unsigned pos;
            if (!location(m, seed, w, h, &pos)) return 0;
            if (!fits(m->back, pos, w, h, 0)) continue;
            for (unsigned j = 0; j < n; ++j, pos += step / 2)
                if (!draw(m, pos, rnr_track_word(m, table + 10 + 2 * j), 0)) return 0;
        }
        table += 10 + 2 * n;
    }
    return 0;
}

static int diagonals(RnrTrack *m, uint8_t *seed) {
    for (unsigned i = 0; i < 250; ++i) {
        unsigned x, y;
        if (!choose(seed, 0xfe, 0, 0xda, &y) || !choose(seed, 0xfe, 8, 0xb6, &x)) return 0;
        unsigned row = rnr_track_word(m, 0x907e + y);
        if (m->failed || row != y * COLS) return 0;
        unsigned pos = (row + x) / 2;
        unsigned flip = m->back[pos] & 2u;
        unsigned step = rnr_track_word(m, 0xb2f7 + flip);
        if (m->failed || (step != 2 * (COLS - 1) && step != 2 * (COLS + 1))) return 0;
        step /= 2;
        unsigned n = 0;
        while (n < 5 && fits(m->back, pos + n * step, 1, 9, flip)) ++n;
        if (n < 2) continue;
        if (!draw(m, pos, 0xa995, 1)) return 0;
        for (unsigned j = 2; j < n; ++j) {
            pos += step;
            unsigned index = rnr_track_random(seed) & 3;
            if (!draw(m, pos, rnr_track_word(m, 0xb2d4 + 2 * index), 1)) return 0;
        }
        if (!draw(m, pos + step, 0xa9a9, 1)) return 0;
    }
    return 1;
}

/* Fill runs of empty strips in column order from bottom right to top left. */
static int fill(RnrTrack *m, uint8_t *seed, unsigned table, int varied) {
    for (unsigned entry = 0; entry < 64; ++entry) {
        unsigned n = rnr_track_word(m, table);
        if (!n) return !m->failed;
        unsigned height = n, mask = 0;
        int step = 0;
        if (varied) {
            mask = rnr_track_word(m, table + 2);
            height = rnr_track_word(m, table + 4);
            int delta = rnr_track_word(m, table + 6);
            if (delta >= 32768) delta -= 65536;
            if (delta > 0 || delta % 2 || n > 256) return 0;
            step = delta / 2;
        }
        if (m->failed || !height || height > ROWS) return 0;
        for (int x = COLS - 1; x >= 0; --x) {
            unsigned run = 0;
            for (int pos = (ROWS - 1) * COLS + x; pos >= 0; pos -= COLS) {
                run = m->back[pos] & 0xfffd ? 0 : run + 1;
                if (run != height) continue;
                unsigned source = table + 2;
                if (varied) {
                    unsigned index;
                    if (!choose(seed, mask, 0, n, &index)) return 0;
                    source = table + 8 + 2 * index;
                }
                if (!draw(m, (unsigned)pos, rnr_track_word(m, source), 1)) return 0;
                run = 0;
                pos += step;
            }
        }
        table += varied ? 8 + 2 * n : 4;
    }
    return 0;
}

static int patterns(RnrTrack *m, uint8_t *seed, unsigned *last) {
    unsigned table = 0xd991;
    for (unsigned entry = 0; entry < 64; ++entry) {
        unsigned n = rnr_track_word(m, table);
        if (!n) return !m->failed;
        if (n > ROWS) return 0;
        uint16_t pattern[ROWS];
        for (unsigned i = 0; i < n; ++i)
            pattern[i] = rnr_track_word(m, table + 2 + 2 * i);
        unsigned handler = rnr_track_word(m, table + 2 + 2 * n);
        unsigned base, mask;
        if (handler == 0xd9ab) { base = 0xd9ba; mask = 6; }
        else if (handler == 0xd9c2) { base = 0xd9d1; mask = 14; }
        else return 0;
        int span = ((int)n - 1) * COLS;
        for (int x = COLS - 1; x >= 0; --x) {
            for (int pos = (ROWS - 1) * COLS + x; pos >= span; pos -= COLS) {
                unsigned i = 0;
                while (i < n && (m->back[pos - (int)i * COLS] & 0xfffd) == pattern[i]) ++i;
                if (i != n) continue;
                pos -= span;
                unsigned source = base + (rnr_track_random(seed) & mask);
                if (!draw(m, (unsigned)pos, rnr_track_word(m, source), 1)) return 0;
                *last = handler;
            }
        }
        table += 4 + 2 * n;
    }
    return 0;
}

unsigned rnr_track_decorate(RnrTrack *m, unsigned track, unsigned terrain) {
    uint8_t seed[10];
    /* The track number is a scenery seed byte, never a table index. */
    if (!m || !m->bank || m->failed || !track || track > UINT8_MAX || !terrain || terrain > 6) return 0;
    memset(seed, (int)track, sizeof(seed));
    /* The last pattern handler shares two bytes with the later pickup seed. */
    unsigned handler = rnr_track_word(m, 0xa22e + 2 * terrain);
    switch (handler) {
    case 0xb213:
        if (!scatter(m, seed, 0xb195, ROAD_MARKER) ||
            !scatter(m, seed, 0xb171, FALLING) || !diagonals(m, seed) ||
            !scatter(m, seed, 0xb187, BOTH_ORIENTED) || !fill(m, seed, 0xb1a7, 1)) return 0;
        clean(m);
        if (!scatter(m, seed, 0xb1ef, BOTH_EMPTY) || !fill(m, seed, 0xb201, 0)) return 0;
        break;
    case 0xbb35:
        if (!fill(m, seed, 0xbad5, 1)) return 0;
        clean(m);
        if (!stacks(m, seed, 0xbb5b) || !scatter(m, seed, 0xbb07, EMPTY) ||
            !fill(m, seed, 0xbca7, 0)) return 0;
        break;
    case 0xc621:
        if (!fill(m, seed, 0xc5bd, 1) || !fill(m, seed, 0xc5d7, 0)) return 0;
        clean(m);
        if (!scatter(m, seed, 0xc5e5, EMPTY) || !fill(m, seed, 0xc607, 1)) return 0;
        break;
    case 0xcf63:
        if (!scatter(m, seed, 0xcf43, ROAD_MARKER)) return 0;
        clean(m);
        if (!scatter(m, seed, 0xcf09, EMPTY) || !fill(m, seed, 0xcf45, 1) ||
            !fill(m, seed, 0xcf55, 0)) return 0;
        break;
    case 0xd971:
        if (!patterns(m, seed, &handler)) return 0;
        clean(m);
        if (!scatter(m, seed, 0xd92f, EMPTY) || !fill(m, seed, 0xd9e1, 0)) return 0;
        break;
    case 0xe34d:
        clean(m);
        if (!stacks(m, seed, 0xe36d) || !scatter(m, seed, 0xe3a3, EMPTY) ||
            !fill(m, seed, 0xe3d5, 0)) return 0;
        break;
    default:
        return 0;
    }
    return m->failed ? 0 : handler;
}
