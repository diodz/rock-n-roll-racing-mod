/* Independent road and scenery expansion. A strip reference occupies one
   word. Source pointers, origins and signed displacements are in bytes. */
#include "rnr_track.h"

enum { COLS = 96, ROWS = 115, STRIDE = 2 * COLS, PLANE_BYTES = ROWS * STRIDE };

static int displacement(unsigned word) {
    return word >= 0x8000 ? (int)word - 65536 : (int)word;
}

/* Rectangular decals store inline rows. Mirroring reverses the source
   columns and selects the alternate orientation of every strip. */
int rnr_track_stamp(RnrTrack *map, unsigned offset, unsigned record, unsigned flip) {
    if (!map || !map->bank || map->failed) return 0;
    if (record < 0x8000 || record > 0xfff8 || (flip != 0 && flip != 2) ||
        (offset & 1) || offset >= PLANE_BYTES) {
        map->failed = 1;
        return 0;
    }
    unsigned w = rnr_track_word(map, record);
    unsigned h = rnr_track_word(map, record + 2);
    if (!w || w > COLS || !h || h > ROWS ||
        offset + (h - 1)*STRIDE + 2*w > PLANE_BYTES || record + 6 + 2*w*h > 0x10000) {
        map->failed = 1;
        return 0;
    }
    for (unsigned y = 0; y < h; ++y) {
        unsigned row = offset/2 + y*COLS;
        unsigned src = record + 6 + 2*y*w;
        for (unsigned x = 0; x < w; ++x) {
            unsigned col = flip ? w - 1 - x : x;
            map->back[row+x] = (uint16_t)(rnr_track_word(map, src + 2*col) | flip);
        }
    }
    return !map->failed;
}

/* Zero is transparent. Additive entries retain the underlying orientation,
   while ordinary entries replace the previous strip. */
static int road_stamp(RnrTrack *map, unsigned src, int origin, unsigned w, unsigned h,
                      int step, unsigned flip) {
    if (!w || w > COLS || h > ROWS || src + 2*w*h > 0x10000) return 0;
    for (unsigned y = 0; y < h; ++y, origin += STRIDE) {
        for (unsigned x = 0; x < w; ++x, src += 2) {
            unsigned value = rnr_track_word(map, src);
            if (!value) continue;
            int offset = origin + (int)x*step;
            if ((offset & 1) || offset < 0 || offset >= PLANE_BYTES) return 0;
            uint16_t *dst = &map->front[offset/2];
            *dst = (uint16_t)((value & 0x8000) ? *dst + (value & 0x7fff) : value ^ flip);
        }
    }
    return !map->failed;
}

/* A column grows upwards. Its first few strips can be below the map. */
static int column(RnrTrack *map, unsigned table, int origin, unsigned elevation,
                  unsigned phase, unsigned flip, unsigned slope) {
    unsigned key = rnr_track_word(map, 0x9238 + 2*elevation) + 2*slope;
    unsigned rows = rnr_track_word(map, table + phase);
    unsigned record = rnr_track_word(map, rows + key);
    unsigned count = rnr_track_word(map, record);
    if (count > ROWS || origin & 1) return 0;
    if (!count) return !map->failed;
    unsigned src = rnr_track_word(map, record + 2);
    for (unsigned y = 0; y < count; ++y, origin -= STRIDE) {
        unsigned offset = (uint16_t)origin;
        if (offset < PLANE_BYTES)
            map->back[offset/2] = (uint16_t)(rnr_track_word(map, src + 2*y) ^ flip);
    }
    return !map->failed;
}

/* A shape's per-terrain table points to a sequence of bands. Each new
   band has its own width and source, and follows the preceding band. */
static int bands(RnrTrack *map, unsigned table, int origin, unsigned elevation) {
    if (!table) return !map->failed;
    unsigned record = rnr_track_word(map, table + 2*elevation);
    unsigned pos = (uint16_t)(origin + rnr_track_word(map, record));
    for (record += 2; pos < PLANE_BYTES; record += 6) {
        unsigned h = rnr_track_word(map, record);
        if (!h) break;
        unsigned w = rnr_track_word(map, record + 2);
        unsigned src = rnr_track_word(map, record + 4);
        if ((pos & 1) || !w || w > COLS) return 0;
        for (unsigned y = 0; y < h && pos < PLANE_BYTES; ++y, pos += STRIDE) {
            if (pos + 2*w > PLANE_BYTES) return 0;
            for (unsigned x = 0; x < w; ++x, src += 2)
                map->back[pos/2+x] = rnr_track_word(map, src);
        }
    }
    return !map->failed;
}

typedef struct {
    unsigned terrain, table, base, alternate;
} Terrain;

static int build_cell(RnrTrack *map, const Terrain *t, const uint8_t *cell, int origin) {
    unsigned kind = cell[0] & 31, phase = 0;
    /* Project the seven profile samples along a diagonal. Jump cells stop
       one strip early and render an additional shape at their origin. */
    if ((kind >= 4 && kind <= 7) || kind == 21 || kind == 22) {
        int reverse = kind == 5 || kind == 7 || kind == 22;
        int direction = reverse ? -1 : 1;
        int offset = origin + STRIDE + (reverse ? 18 : -2);
        unsigned flip = reverse ? 2 : 0;
        int n = kind == 6 || kind == 7 ? 5 : 6;
        for (int j = 0; j < n; ++j) {
            int index = reverse ? 9-j : 3+j;
            unsigned start = cell[index], end = cell[index+direction];
            unsigned slope = end + 2 - start;
            if (start > 4 || end > 4 || slope > 4) return 0;
            if (t->table && !column(map, t->table, offset + (int)t->base,
                                    end, phase, flip, slope)) return 0;
            unsigned slopes = rnr_track_word(map, 0x91b4 + phase);
            unsigned ptr = rnr_track_word(map, slopes + 2*slope);
            int road = offset - rnr_track_word(map, 0x907e + 2*start);
            if (!road_stamp(map, ptr+2, road, 6, rnr_track_word(map, ptr),
                            -STRIDE + 2*direction, flip)) return 0;
            phase ^= t->alternate;
            offset += STRIDE + 2*direction;
        }
    }
    /* Shapes shared by curves, junctions, jumps and start cells. */
    static const unsigned shapes[] = {
        0xa08c, 0xa13c, 0x9242, 0x9348, 0x944e, 0x9582, 0x991e, 0x968a,
        0x9a68, 0x97d4, 0x9a68, 0x991e, 0x97d4, 0x968a, 0x9bb2, 0x9ffc, 0xa044
    };
    if (kind < 6 || kind > 22) return !map->failed;
    unsigned ptr = shapes[kind-6], elevation = cell[kind == 20 ? 5 : 3];
    if (elevation > 4) return 0;
    int pos = origin + displacement(rnr_track_word(map, ptr));
    pos -= rnr_track_word(map, 0x907e + 2*elevation);
    unsigned w = rnr_track_word(map, ptr+2);
    unsigned h = rnr_track_word(map, ptr+4);
    if (!road_stamp(map, ptr+6, pos, w, h, 2, 0)) return 0;
    if (!t->table) return 1;
    pos += STRIDE * (int)h;
    unsigned handler = rnr_track_word(map, 0x8ec7 + 2*kind);
    if (handler == 0x8eb8) return 1;
    if (handler == 0x8f07) {
        unsigned table = rnr_track_word(map, ptr + 6 + 2*w*h + 2*t->terrain);
        return bands(map, table, pos, elevation);
    }
    if (handler != 0x8f72 && handler != 0x8f86) return 0;
    /* The crossing continues the lower road in the background plane. */
    int left = handler == 0x8f86;
    pos += (int)t->base - 9*STRIDE + (left ? 20 : 0);
    for (unsigned j = 0; j < 6; ++j) {
        if (!column(map, t->table, pos, elevation, phase, left ? 2 : 0, 2)) return 0;
        pos += STRIDE + (left ? -2 : 2);
        phase ^= t->alternate;
    }
    return 1;
}

static int detail(RnrTrack *map, unsigned record, int offset) {
    unsigned width = rnr_track_word(map, record);
    unsigned height = rnr_track_word(map, record+2);
    return road_stamp(map, record+4, offset, width, height, 2, 0);
}

/* Details are a second pass so that adjacent cells cannot paint over them. */
static int details(RnrTrack *map, const uint8_t *cell, int origin) {
    unsigned kind = cell[0] & 31;
    unsigned slot = cell[14], effect = cell[15];
    if (kind >= 4 && kind <= 7 && slot && effect >= 1 && effect <= 6) {
        unsigned record = rnr_track_word(map, 0xa74b + 2*(effect-1));
        if (!record) return !map->failed;
        unsigned place = (kind & 1 ? 0xa767 : 0xa757) + 4*((slot-1) & 3);
        int pos = origin - rnr_track_word(map, 0x907e + 2*cell[6]);
        pos += rnr_track_word(map, place);
        return rnr_track_stamp(map, (uint16_t)pos, record, rnr_track_word(map, place+2));
    }
    unsigned height = cell[kind == 20 ? 5 : 3];
    int pos = origin - rnr_track_word(map, 0x907e + 2*height);
    switch (kind) {
    case 2: return detail(map, 0x9f34, pos+0x188);
    case 3: return detail(map, 0x9f98, pos+0x17e);
    case 8: case 12: case 13: case 17: case 19:
        return detail(map, 0xa1f6, pos+0xbc);
    case 9: case 14: case 15: case 16: case 18:
        return detail(map, 0xa1ec, pos+0xd4);
    case 20: return detail(map, 0xa1f6, pos+0xbc) && detail(map, 0xa1ec, pos+0xd4);
    default: return !map->failed;
    }
}

static int markers(RnrTrack *map) {
    for (unsigned i = 0; i < 2; ++i) {
        unsigned descriptor = 0xa23e + 6*i;
        if (rnr_track_word(map, descriptor) != 1 ||
            rnr_track_word(map, descriptor+4) != (i ? 0xa24c : 0xa251)) return 0;
        unsigned match = rnr_track_word(map, descriptor+2);
        unsigned replace = rnr_track_word(map, 0xa274 + 2*i);
        map->markers[i] = 0;
        for (int x = COLS-1; x >= 0; --x) {
            for (int pos = (ROWS-1)*COLS + x; pos >= 0; pos -= COLS) {
                if ((map->front[pos] & 0xfffdu) != match) continue;
                unsigned flip = map->front[pos] & 2;
                int target = 2*pos + displacement(rnr_track_word(map, 0xa270 + flip));
                if (target < 0 || target >= PLANE_BYTES || (target & 1)) return 0;
                map->front[target/2] = (uint16_t)(replace | flip);
                ++map->markers[i];
            }
        }
    }
    return rnr_track_word(map, 0xa24a) == 0 && !map->failed;
}

int rnr_track_roads(RnrTrack *map, const uint8_t *cells, unsigned terrain) {
    if (!map || !map->bank || !cells || map->failed || terrain < 1 || terrain > 6) return 0;
    Terrain t = {terrain, rnr_track_word(map, 0x9164 + 2*terrain),
                 rnr_track_word(map, 0x9174 + 2*terrain),
                 rnr_track_word(map, 0x91a4 + 2*terrain)};
    if (t.alternate && t.alternate != 2) return 0;
    uint16_t back = rnr_track_word(map, 0x9194 + 2*terrain);
    uint16_t front = rnr_track_word(map, 0x9184 + 2*terrain);
    for (unsigned i = 0; i < ROWS*COLS; ++i) {
        map->back[i] = back;
        map->front[i] = front;
    }
    for (unsigned i = 0; i < 64; ++i) {
        if (!build_cell(map, &t, cells + 16*i, rnr_track_word(map, 0x91b8 + 2*i))) return 0;
    }
    for (unsigned i = 0; i < 64; ++i) {
        if (!details(map, cells + 16*i, rnr_track_word(map, 0x91b8 + 2*i))) return 0;
    }
    return markers(map);
}
