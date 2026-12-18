#include "rnr_raster.h"
#include <string.h>

enum { EMPTY, MIXED, SOLID };

/* Convert each planar byte to the low bit of eight packed 4-bit pixels. */
static uint32_t tile_row(const uint8_t *p, const uint32_t *table) {
    return table[p[0]] | (table[p[1]] << 1) |
           (table[p[16]] << 2) | (table[p[17]] << 3);
}

static uint32_t rgb(unsigned v) {
    return (v << 3) | (v >> 2);
}

void rnr_raster_prepare(RnrRaster *r, const uint8_t *ram, const uint8_t *vram,
                        const uint16_t *colors) {
    r->ram = ram;
    r->vram = vram;
    r->ground = r->palette;
    if (!r->spread[0][1]) {
        for (unsigned n = 0; n < 256; ++n) {
            for (unsigned i = 0; i < 8; ++i) {
                r->spread[0][n] |= ((n >> (7-i)) & 1u) << (4*i);
                r->spread[1][n] |= ((n >> i) & 1u) << (4*i);
            }
        }
    }
    for (unsigned i = 0; i < 256; ++i) {
        unsigned c = colors[i];
        r->palette[i] = 0xff000000u | rgb(c & 31) |
                        (rgb((c >> 5) & 31) << 8) | (rgb((c >> 10) & 31) << 16);
    }
    /* Recheck live VRAM even on paused frames. Row flips and opacity are
       shared by all cameras, including tiles animated or replaced mid-race. */
    for (unsigned t = 0; t < 1024; ++t) {
        const uint8_t *p = vram + 0x8000 + 32*t;
        unsigned any = 0, all = 255;
        for (unsigned j = 0; j < 8; ++j, p += 2) {
            unsigned mask = p[0] | p[1] | p[16] | p[17];
            any |= mask;
            all &= mask;
            unsigned k = t*8 + j;
            uint32_t bits = tile_row(p,r->spread[0]);
            if (r->rows[0][k] == bits) continue;
            r->rows[0][k] = bits;
            r->rows[1][k] = tile_row(p,r->spread[1]);
        }
        r->coverage[t] = all == 255 ? SOLID : any ? MIXED : EMPTY;
    }
}

/* Four stops per world give the deepest shadows and brightest highlights
   separate hues. Regrade 128 palette entries once per frame, before the
   cameras split. Never write CGRAM or change sprite, decal or HUD colors. */
void rnr_raster_world(RnrRaster *r, unsigned world) {
    static const uint8_t ramps[3][4][3] = {
        {{ 0, 6,19}, {  8,111,105}, { 57,205,153}, {223,255,213}}, /* Aurelia */
        {{18, 2,21}, {151, 52, 43}, {253,136, 64}, {255,239,194}}, /* Helion */
        {{ 5, 2,31}, { 73, 59,158}, {178,149,248}, {255,239,255}}, /* Vesper */
    };
    r->ground = r->palette;
    if (world < 7 || world > 9) return;
    rnr_raster_grade(r, ramps[world-7], 2);
}

void rnr_raster_grade(RnrRaster *r, const uint8_t ramp[4][3], unsigned strength) {
    for (unsigned i = 0; i < 128; ++i) {
        uint32_t c = r->palette[i], color = 0xff000000u;
        unsigned luma = (3*(c & 255) + 5*((c >> 8) & 255) + ((c >> 16) & 255)) / 9;
        unsigned stop = (3*luma) >> 8, t = (3*luma) & 255;
        for (unsigned k = 0; k < 3; ++k) {
            unsigned v = ((256-t)*ramp[stop][k] + t*ramp[stop+1][k]) >> 8;
            unsigned original = (c >> (8*k)) & 255;
            color |= ((strength*v + (4-strength)*original) / 4) << (8*k);
        }
        r->terrain[i] = color;
    }
    r->ground = r->terrain;
}

/* Both indirections in the course map are data-dependent. A missing byte
   contributes zero, including a partial word at the end of WRAM. */
static unsigned word(const uint8_t *ram, unsigned addr) {
    if (addr >= 0x1ffff) return addr == 0x1ffff ? ram[addr] : 0;
    return ram[addr] | ((unsigned)ram[addr+1] << 8);
}

static int valid_target(const RnrRaster *r) {
    return r->width > 0 && r->width <= 342 && r->height > 0 && r->height <= 224 &&
           r->output && (!r->tiles || (!!r->owners == !!r->effects));
}

/* See rnr_overlay_cell and the packed branch of remaster.js. Preserve
   the original empty sentinel even for a cell with every bit set. */
static inline uint16_t terrain_word(const RnrRaster *r, unsigned cell) {
    return (uint16_t)(r->owners || cell == UINT16_MAX ? cell : cell & 0xc3ff);
}

static const uint32_t *pattern(const RnrRaster *r, unsigned cell) {
    return r->rows[(cell >> 14) & 1] + (cell & 1023) * 8;
}

static const uint32_t *colors_for(const RnrRaster *r, unsigned cell) {
    const uint32_t *colors = (cell & 1023) >= 1014 ? r->palette : r->ground;
    return colors + ((cell >> 10) & 7) * 16;
}

/* Most cells are a completely opaque floor with an empty upper layer.
   Resolve those once per cell instead of testing two layers per pixel. */
static void solid(RnrRaster *r, int pos, unsigned cell, int depth, int first, int last) {
    const uint32_t *rows = pattern(r,cell), *palette = colors_for(r,cell);
    const uint64_t pair = (uint64_t)terrain_word(r,cell) * UINT64_C(0x0001000100010001);
    for (int j = first; j < last; ++j, pos += r->width) {
        uint32_t row = rows[cell & 0x8000 ? 7-j : j];
        for (unsigned i = 0; i < 8; ++i, row >>= 4)
            r->output[pos+i] = palette[row & 15];
        memset(r->depth+pos,depth,8);
        if (r->tiles) {
            memcpy(r->tiles+pos,&pair,sizeof(pair));
            memcpy(r->tiles+pos+4,&pair,sizeof(pair));
        }
    }
}

/* Negative scroll positions must round down to the preceding tile. */
static int tile_origin(int n) {
    return n / 8 - (n % 8 < 0);
}

void rnr_terrain(RnrRaster *r, int left, int top) {
    if (!valid_target(r)) return;
    const uint8_t *ram = r->ram;
    if (r->tiles && r->owners) {
        size_t count = (size_t)r->width * r->height;
        memset(r->owners,0,count);
        memset(r->effects,0xff,count*sizeof(*r->effects));
        memset(r->visible,0,sizeof(r->visible));
    }
    for (int y = -(top & 7), row = tile_origin(top); y < r->height; y += 8, ++row) {
        /* The game alternates pairs of four-tile rows beyond the map. */
        unsigned edge = 4 + (row & 3)*2;
        int first = y < 0 ? -y : 0, last = r->height-y < 8 ? r->height-y : 8;
        for (int x = -(left & 7), col = tile_origin(left); x < r->width; x += 8, ++col) {
            unsigned bg_ref = edge, fg_ref = edge, base = 0x189c0 + (col & 3)*2;
            if ((unsigned)col < 384 && (unsigned)row < 114) {
                unsigned p = row*192 + (col >> 2)*2;
                bg_ref = word(ram,0x10000+p);
                fg_ref = word(ram,0x3500+p);
            }
            unsigned bg = word(ram,base + word(ram,0x15dc0+bg_ref));
            unsigned fg = word(ram,base + word(ram,0x15dc0+fg_ref));
            /* A raised background (e.g. a bridge) beats ordinary foreground. */
            int db = bg & 0x2000 ? 8 : 5, df = fg & 0x2000 ? 9 : 6;
            unsigned front = db > df ? bg : fg, back = db > df ? fg : bg;
            int high = db > df ? db : df, low = db > df ? df : db;
            int a = r->coverage[front & 1023], b = r->coverage[back & 1023];
            if (r->tiles && r->owners) {
                if (a != EMPTY) r->visible[front & 1023] = 1;
                if (a != SOLID && b != EMPTY) r->visible[back & 1023] = 1;
            }
            int pos = (y+first)*r->width + x;
            if (x >= 0 && x+8 <= r->width && (a == SOLID || (a == EMPTY && b == SOLID))) {
                solid(r,pos,a == SOLID ? front : back,a == SOLID ? high : low,first,last);
                continue;
            }
            int start = x < 0 ? -x : 0, end = r->width-x < 8 ? r->width-x : 8;
            const uint32_t *fr = pattern(r,front), *br = pattern(r,back);
            const uint32_t *fp = colors_for(r,front), *bp = colors_for(r,back);
            for (int j = first; j < last; ++j, pos += r->width) {
                uint32_t u = fr[front & 0x8000 ? 7-j : j] >> (4*start);
                uint32_t v = br[back & 0x8000 ? 7-j : j] >> (4*start);
                for (int i = start; i < end; ++i, u >>= 4, v >>= 4) {
                    int k = pos + i;
                    if (u & 15) {
                        r->output[k] = fp[u & 15];
                        r->depth[k] = (uint8_t)high;
                        if (r->tiles) r->tiles[k] = terrain_word(r,front);
                    } else if (v & 15) {
                        r->output[k] = bp[v & 15];
                        r->depth[k] = (uint8_t)low;
                        if (r->tiles) r->tiles[k] = terrain_word(r,back);
                    } else {
                        r->output[k] = r->palette[0];
                        r->depth[k] = 0;
                        if (r->tiles) r->tiles[k] = UINT16_MAX;
                    }
                }
            }
        }
    }
}

/* The effect atlas stacks three sprite banks at y = 0, 64, 96. Only the
   first two rows of shadow tiles in the last band have opaque pixels. */
static unsigned effect_cell(unsigned addr) {
    unsigned tile;
    if (addr >= 0x6800 && addr < 0x7800) tile = (addr-0x6800) >> 5;
    else if (addr >= 0x5800 && addr < 0x6000) tile = 128 + ((addr-0x5800) >> 5);
    else if (addr >= 0x4980 && addr < 0x4a00) tile = 192 + ((addr-0x4980) >> 5);
    else if (addr >= 0x4b80 && addr < 0x4c00) tile = 208 + ((addr-0x4b80) >> 5);
    else return UINT16_MAX;
    return ((tile & 15) << 3) | ((tile >> 4) << 10);
}

static void blit(RnrRaster *r, int x, int y, unsigned addr, unsigned pal,
                 int flip_x, int flip_y, int priority, int hud, int owner, unsigned effect) {
    if (x >= r->width || y >= r->height || x <= -8 || y <= -8) return;
    const uint32_t *table = r->spread[!!flip_x];
    int start = x < 0 ? -x : 0, end = r->width-x < 8 ? r->width-x : 8;
    for (int j = y < 0 ? -y : 0; j < 8 && y+j < r->height; ++j) {
        int sy = flip_y ? 7-j : j;
        const uint8_t *p = r->vram + addr + 2*sy;
        uint32_t row = hud ? table[p[0]] | (table[p[1]] << 1) : tile_row(p,table);
        if (!row) continue;
        int pos = (y+j)*r->width + x;
        for (int i = start; i < end; ++i) {
            int k = pos + i;
            unsigned pixel = (row >> (4*i)) & 15;
            if (!pixel || priority < r->depth[k]) continue;
            r->output[k] = r->palette[pal+pixel];
            r->depth[k] = (uint8_t)priority;
            /* Only the winning opaque source is eligible for replacement.
               The HUD writes no terrain, vehicle or effect identity. */
            rnr_overlay_cell(r,k,owner,effect | (flip_x ? 0x4000 + 7-i : i) |
                             (flip_y ? 0x8000 : 0) | (sy << 7));
        }
    }
}

void rnr_hud_tile(RnrRaster *r, int x, int y, unsigned cell) {
    if (!valid_target(r)) return;
    blit(r,x,y,0x6000+(cell & 1023)*16,((cell >> 10) & 7)*4,
         cell & 0x4000,cell & 0x8000,11,1,0,UINT16_MAX);
}

void rnr_sprite(RnrRaster *r, int x, int y, int size, unsigned tile,
                unsigned attr, int owner, int fx) {
    static const uint8_t priorities[] = {2,4,7,10};
    if (!valid_target(r) || size <= 0 || size > 32 || (size & 7) ||
        x >= r->width || y >= r->height || x <= -size || y <= -size) return;
    unsigned base = attr & 1 ? 0x6000 : 0x4000, pal = 128 + (attr & 14)*8;
    int flip_x = attr & 64, flip_y = attr & 128, priority = priorities[(attr >> 4) & 3];
    for (int j = 0; j < size; j += 8) {
        for (int i = 0; i < size; i += 8) {
            unsigned n = ((tile + 2*j) & 240) | ((tile + (i >> 3)) & 15);
            unsigned addr = base + n*32;
            blit(r,x+(flip_x ? size-8-i : i),y+(flip_y ? size-8-j : j),
                 addr,pal,flip_x,flip_y,priority,0,owner,
                 fx && r->effects ? effect_cell(addr) : UINT16_MAX);
        }
    }
}
