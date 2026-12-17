#include "rnr_map12.h"
#include "rnr_equipment.h"
#include "rnr_resource.h"
#include <string.h>

static void put(uint8_t *p, unsigned value) {
    p[0] = (uint8_t)value;
    p[1] = (uint8_t)(value >> 8);
}

static int layout(const uint8_t *store, uint8_t *r, unsigned track) {
    if (track > RNR_STOCK_LAST) {
        const RnrCourse *course = rnr_series_course(track);
        return course && rnr_install_course(course,r);
    }
    uint8_t data[0x4d4];
    if (rnr_resource(store,0x96+track,data,sizeof data) != sizeof data) return 0;
    memcpy(r+0x1b00,data,1024);
    memcpy(r+0xa99,data+0x400,64);
    memcpy(r+0xd75,data+0x440,64);
    memcpy(r+0x1f00,data+0x480,64);
    memcpy(r+0xdb5,data+0x4c0,16);
    r[0x1f42] = data[0x4d0];
    r[0x1f43] = data[0x4d1];
    r[0x1f40] = data[0x4d2];
    r[0x13bf] = track;
    return 1;
}

static int minimap(const uint8_t *store, const uint8_t *r, unsigned planet, uint8_t *vram) {
    /* The minimap uses the raw ramp symbols. The driving cells are
       normalized only after every visual consumer has read them. */
    for (unsigned i=0; i<64; ++i) {
        unsigned type = r[0x1b00+16*i];
        if (type < 2 || type > 23) return 0;
        uint8_t *cell = vram+0x7842+64*(i/8)+2*(i%8);
        memcpy(cell,RNR_TABLE(store,0x4d12+2*type),2);
    }
    if (planet != 4) return 1;
    /* The independent race starts on NHO snow frame five. Only blank
       minimap positions can receive a snow stamp. */
    const uint8_t *frame = RNR_TABLE(store,0x9755c);
    const uint8_t *end = frame + (0x97ad0-0x9755c);
    for (unsigned i=0; i<=5; ++i) {
        if (end-frame < 2) return 0;
        unsigned count = rnr_resource_word(frame);
        frame += 2;
        if (!count || count > (unsigned)(end-frame)/4) return 0;
        if (i == 5) for (unsigned j=0; j<count; ++j) {
            unsigned pos = rnr_resource_word(frame+4*j)-0x3c21;
            if (pos >= 8*32 || pos%32 >= 8) continue;
            uint8_t *cell = vram+0x7842+2*pos;
            if (rnr_resource_word(cell) == 0x2000) memcpy(cell,frame+4*j+2,2);
        }
        frame += 4*count;
    }
    return 1;
}

static int graphics(JSV10_2Machine *m, unsigned planet) {
    const uint8_t *store = m->rom;
    uint8_t *r = m->wram, *video = m->ppu.vram;
    unsigned rows = rnr_resource_word(RNR_TABLE(store,0x4332+2*planet));
    unsigned groups = rnr_resource_word(RNR_TABLE(store,0x4326+2*planet));
    unsigned colors = rnr_resource_word(RNR_TABLE(store,0x433e + 2*planet));
    unsigned atlas = rnr_resource_word(RNR_TABLE(store,0x434a+2*planet));
    if (rows >= 24 || groups >= 24 || colors >= 24 || atlas >= 24) return 0;
    /* Clear the gaps between variable-length terrain atlases, dictionaries
       and decal pools so a previous course cannot leak into this one. */
    memset(r+0x189c0,0,6064);
    memset(video+0x7800,0,0x8800);
    if (rnr_resource(store,rows,r+0x15dc0,5320) != 5320 ||
        !rnr_resource(store,groups,r+0x189c0,6064) ||
        !rnr_resource(store,atlas,video+0x8000,0x7ec0) ||
        rnr_resource(store,0x78,video+0xfec0,320) != 320 ||
        rnr_resource(store,0x30,video+0x6000,1024) != 1024 ||
        rnr_resource(store,0x79,video+0x6400,1024) != 1024 ||
        rnr_resource(store,0x80,video+0x6800,4096) != 4096 ||
        rnr_resource(store,colors,r+0x2000,256) != 256 ||
        !minimap(store,r,planet,video)) return 0;
    /* The race renderer derives palette cycles from its own tick. */
    r[0x2000] = r[0x2001] = 0;
    for (unsigned i=0; i<128; ++i) m->ppu.cgram[i] = rnr_resource_word(r+0x2000+2*i);
    memset(m->ppu.cgram_known_lo,1,128);
    memset(m->ppu.cgram_known_hi,1,128);
    memset(m->ppu.vram_known+0x6000,1,0xa000);
    return 1;
}

static void normalize(uint8_t *r, unsigned effect) {
    for (unsigned i=0; i<64; ++i) {
        uint8_t *cell = r+0x1b00+16*i;
        if (cell[0] == 2 || cell[0] == 3) cell[0] = 23;
        else if (cell[0] == 6 || cell[0] == 7) {
            cell[0] -= 2;
            ++cell[13];
        }
        if (cell[15] == 1) {
            cell[15] = effect;
            ++cell[13];
        }
    }
}

void rnr_map12_start(uint8_t *r, unsigned seats) {
    /* The pre-race boost check used one random draw per eligible CPU
       after placement. Keep this seed for replay consistency without
       issuing a control input before the independent race has begun. */
    unsigned cell = r[0x1f42];
    if (cell >= 64 || r[0x255]) return;
    unsigned next = r[0xa99+cell], beyond = 2*next-cell;
    if (next >= 64 || beyond >= 64) return;
    unsigned a = r[0x1b00+16*next], b = r[0x1b00+16*beyond];
    if ((a >= 8 && (a < 20 || a == 23)) || (b >= 8 && (b < 20 || b == 23))) return;
    for (unsigned i=seats; i<4; ++i) {
        if (!r[0xe25+i] || !r[0xea9+i]) continue;
        for (unsigned j=0; j<3; ++j) {
            if (rnr_equip_decode(j,r[0xe33+4*j+i]) != 6) continue;
            rnr_track_random(r+0x1f45);
            break;
        }
    }
}

int rnr_map12(JSV10_2Machine *m, const RnrMods *mods, unsigned planet,
              unsigned track, unsigned laps) {
    if (!m || !m->rom || !mods || planet >= 6 || !track || track >= RNR_COURSE_SLOTS ||
        laps > 9 || !layout(m->rom,m->wram,track)) return 0;
    uint8_t *r = m->wram;
    if (!laps && mods->assets && !r[0x255] && !r[0x31c]) laps = mods->assets->laps[track];
    if (laps) r[0x1f40] = laps;
    if (!r[0x1f40] || r[0x1f40] > 9 || r[0x1f42] >= 64 || !graphics(m,planet)) return 0;
    r[0x1f44] = RNR_BUS_DATA(m->rom,0x4320+planet);
    if (!rnr_track_grid(m)) return 0;
    normalize(r,RNR_BUS_DATA(m->rom,0x431a+planet));

    /* Keep the original pickup projection even with separate full-height
       cameras. Both paths resolve to a 100-pixel inverse projection. */
    unsigned solo = r[0xbff] == 1, y = solo ? 100 : 44;
    put(r+0x32e,solo);
    put(r+0xad9,y);
    for (unsigned i=0; i<2; ++i) {
        put(r+0xadb+8*i,104);
        put(r+0xadd+8*i,104);
        put(r+0xadf+8*i,y);
        put(r+0xae1+8*i,158);
    }
    memset(r+0xa36,255,4);
    return 1;
}
