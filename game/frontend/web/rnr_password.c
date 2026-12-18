#include "rnr_password.h"
#include "rnr_inventory.h"
#include "rnr_fleet.h"
#include "rnr_paint.h"
#include "rnr_resource.h"
#include "rnr_roster.h"
#include "rnr_shop.h"
#include <string.h>

/* Passwords carry 44 bits of driver and career data under a 16-bit
   check word. The three cash digits count thousands. Each slot stores
   the displayed characters in the same RAM used by the options screen. */
static const char alphabet[] = "BCDFGHJKLMNPQRSTVWXYZ0123456789!";
static const uint8_t paints[] = {2,0,4,5,3};
static const uint64_t scramble = UINT64_C(0xb29a56b2b2ebb20);
enum { FIRST=0x13dc, FIELD=0x2cd, DONE=0x2d8,
       HELD=0x1fb00, ERROR_FLAG=HELD+4, EXIT_KIND=HELD+5 };
enum { CONFIRM=0xd0c0, LEFT=0x200, RIGHT=0x100, UP=0x800, DOWN=0x400,
       BACK=0x20, NEXT=0x10, QUIET=1, MOVE, ACCEPT, DENY };

static unsigned check_word(uint64_t data) {
    uint64_t bits = data << 20;
    return (bits ^ (bits>>16) ^ (bits>>32) ^ (bits>>48) ^ 0x6573) & 65535;
}

static int encode(uint8_t *out, const uint8_t *r, unsigned slot) {
    const uint8_t *p = r + slot;
    /* Legacy passwords accept only the original five indices. Browser
       saves retain the exact paint, including all four new shades. */
    static const uint8_t legacy[] = {3,2,0,2}; /* orange, silver, purple, white */
    unsigned paint = 0, id = p[0x2a2];
    if (id >= 6 && id <= 9) id = legacy[id-6];
    while (paint < sizeof paints && paints[paint] != id) ++paint;
    if (paint == sizeof paints || !rnr_model_valid(p[0x2a0]) || r[0x299] >= RNR_PLANETS ||
        r[0x29a] > 1 || r[0x336] > 2) return 0;
    /* A password can represent only the seven original abilities.
       Extended drivers retain their full identity in normal saves. */
    uint64_t data = r[0x336];
    const uint8_t *cash = r + 0xe06 + 4*slot;
    data = (data<<12) | (cash[2]<<4) | (cash[1]>>4);
    data = (data<<3) | rnr_ability(p[0x29c]);
    data = (data<<1) | r[0x29a];
    data = (data<<3) | r[0x299];
    data = (data<<3) | paint;
    data = (data<<3) | p[0x2a0];
    static const unsigned levels[] = {0xdfe,0xe02,0xdfa,0xdf6};
    for (unsigned i=0; i<4; ++i) data = (data<<2) | (p[levels[i]] & 3);
    for (int i=2; i>=0; --i) {
        unsigned id = rnr_equip_decode(i,p[0xe33+4*i]);
        if (id >= RNR_EQUIPMENT_COUNT) return 0;
        data = (data<<3) | (p[0xe6f+4*rnr_stock_index(p,0,id)] & 7);
    }
    uint64_t bits = (data | (uint64_t)check_word(data)<<44) ^ scramble;
    for (int i=11; i>=0; --i, bits>>=5) out[i] = alphabet[bits & 31];
    return 1;
}

static void format(char out[15], const uint8_t *code) {
    for (unsigned i=0; i<3; ++i) {
        memcpy(out+5*i,code+4*i,4);
        out[5*i+4] = i == 2 ? 0 : ' ';
    }
}

int rnr_password_encode(char out[15], const uint8_t *r, unsigned slot) {
    uint8_t code[12];
    if (!out || !r || slot > 1 || !encode(code,r,slot)) return 0;
    format(out,code);
    return 1;
}

typedef struct {
    unsigned difficulty, cash, hero, division, planet, paint, model;
    unsigned level[4], gear[3];
} Profile;

static int symbol(unsigned ch) {
    const char *p = ch ? strchr(alphabet,ch) : NULL;
    return p ? (int)(p-alphabet) : -1;
}

static int decode(Profile *v, const uint8_t *code) {
    uint64_t bits = 0;
    for (unsigned i=0; i<12; ++i) {
        int n = symbol(code[i]);
        if (n < 0) return 0;
        bits = (bits<<5) | (unsigned)n;
    }
    bits ^= scramble;
    if (bits == UINT64_C(0xb7dba76b53c44df)) return 2; /* Hall of Heroes */
    if (bits>>44 != check_word(bits)) return 0;
    v->difficulty = (bits>>42)&3;
    v->cash = (bits>>30)&4095;
    v->hero = (bits>>27)&7;
    v->division = (bits>>26)&1;
    v->planet = (bits>>23)&7;
    v->paint = (bits>>20)&7;
    v->model = (bits>>17)&7;
    for (unsigned i=0; i<4; ++i) v->level[i] = (bits>>(9+2*i))&3;
    for (unsigned i=0; i<3; ++i) v->gear[i] = (bits>>(3*i))&7;
    /* A valid check word alone does not make an index safe. */
    return v->difficulty <= 2 && v->hero < RNR_HEROES && v->planet < RNR_PLANETS &&
           v->paint < sizeof paints && rnr_model_valid(v->model) && v->cash>>8 <= 9 &&
           ((v->cash>>4)&15) <= 9 && (v->cash&15) <= 9;
}

static void install(JSV10_2Machine *m, const Profile *v, unsigned slot) {
    uint8_t *r = m->wram, *p = r + slot;
    /* Both players start at the lower difficulty and earlier planet.
       If either is still in division B, both race that division. */
    if (!slot || v->difficulty < r[0x336]) r[0x336] = v->difficulty;
    if (!slot || v->planet < r[0x299]) r[0x299] = v->planet;
    r[0x29a] = v->division | (slot && r[0x29a]);
    p[0x29c] = v->hero;
    p[0x212] = rnr_voice(m,v->hero);
    p[0x2a0] = v->model;
    p[0x2a2] = paints[v->paint];
    if (!rnr_paint_available(v->model,p[0x2a2]) ||
        (slot && p[0x2a2] == r[0x2a2] &&
        (rnr_model_paints(v->model) != RNR_STOCK_PAINTS ||
         rnr_model_paints(r[0x2a0]) != RNR_STOCK_PAINTS))) {
        p[0x2a2] = rnr_paint_at(v->model,0);
        if (slot && p[0x2a2] == r[0x2a2]) p[0x2a2] = rnr_paint_at(v->model,1);
    }
    uint8_t *cash = r + 0xe06 + 4*slot;
    cash[0] = cash[3] = 0;
    cash[1] = (uint8_t)(v->cash<<4);
    cash[2] = v->cash>>4;
    p[0xdf6] = v->level[0];
    p[0xdfa] = v->level[1];
    p[0xe02] = v->level[2];
    p[0xdfe] = v->level[3];
    for (unsigned i=0; i<3; ++i) {
        unsigned id = rnr_shop_item(m->rom,slot,v->model,i);
        p[0xe33+4*i] = rnr_equip_encode(i,id);
    }
    for (unsigned i=0; i<3; ++i) {
        unsigned id = rnr_stock_index(p,0,rnr_equip_decode(i,p[0xe33+4*i]));
        unsigned max = rnr_dealer_capacity(slot,v->model,i);
        p[0xe6f+4*id] = v->gear[i] > max ? max : v->gear[i];
    }
}

void rnr_password_enter(uint8_t *r) {
    r[0x355] = 8;
    r[0x356] = r[0x35f] = r[0x33c] = 0;
    r[0x255] = r[0x31b] = r[0x31c] = r[0xf0e] = r[0x33b] = 0;
    r[0x299] = r[0x29b] = r[0x336] = r[0x2d5] = 0;
    r[0x29a] = 1;
    memset(r+HELD,0,6);
    memset(r+FIELD,0,4);
    r[0x2d4] = r[0xbff] == 2;
    r[DONE] = 0;
    r[DONE+4] = r[0xbff] == 1;
    r[0x2a0] = 3;
    r[0x2a1] = 2;
    r[0x2a2] = 4;
    r[0x2a3] = 0;
    for (unsigned i=0; i<2; ++i) {
        /* CLR regenerates this slot's starting password. Build from the
           same neutral defaults after a demo or previous career. */
        r[0x29c+i] = i;
        r[0xe33+i] = r[0xe3b+i] = 1;
        r[0xe37+i] = 2;
        for (unsigned j=0; j<4; ++j) r[0xdf6+4*j+i] = 0;
        for (unsigned j=0; j<8; ++j) r[0xe6f+4*j+i] = 1;
        uint8_t *cash = r + 0xe06 + 4*i;
        cash[0] = cash[2] = cash[3] = 0;
        cash[1] = 0x20;
        encode(r+FIRST+12*i,r,i);
    }
}

int rnr_password_valid(const uint8_t *r) {
    if (!r || r[0x355] != 8 || r[0x356] || r[0x35f] > 15 || r[0xbff] < 1 || r[0xbff] > 2 ||
        r[0x255] || r[0x31b] || r[0x31c] || r[0xf0e] || r[0x33b] || r[0x33c] > 1 ||
        r[0x299] || r[0x29a] != 1 || r[0x29b] || r[0x336] || r[0x2d5] ||
        r[0x2d4] != r[0xbff]-1 || r[ERROR_FLAG] > 1 || r[EXIT_KIND] > 2 ||
        r[DONE] > 1 || r[DONE+4] > 1 || (!r[0x2d4] && !r[DONE+4])) return 0;
    int special = 0;
    for (unsigned i=0; i<r[0xbff]; ++i) {
        unsigned cell = r[FIELD+2*i+1];
        if (r[FIELD+2*i] >= 12 || cell >= 40 || (cell >= 34 && cell < 38)) return 0;
        const uint8_t *code = r+FIRST+12*i;
        for (unsigned j=0; j<12; ++j) if (symbol(code[j]) < 0) return 0;
        if (r[DONE+4*i]) {
            Profile v;
            int type = decode(&v,code);
            if (!type) return 0;
            if (type == 2) special = 1;
        }
    }
    return r[EXIT_KIND] == (special ? 2 : r[DONE] && r[DONE+4]);
}

void rnr_password_latch(uint8_t *r, const uint16_t held[4]) {
    for (unsigned i=0; i<2; ++i) {
        r[HELD+2*i] &= held[i];
        r[HELD+2*i+1] &= held[i]>>8;
    }
}

/* Four rows of symbols plus two arrows, CLR and END. The empty
   middle four cells in the last row are skipped in both directions. */
static int edit(uint8_t *r, unsigned slot, unsigned edge) {
    uint8_t *position = r+FIELD+2*slot, *code = r+FIRST+12*slot;
    unsigned cell = position[1];
    if (edge & DOWN) {
        cell = (cell+8)%40;
        if (cell >= 34 && cell < 38) cell -= 32;
    }
    if (edge & UP) {
        cell = (cell+32)%40;
        if (cell >= 34 && cell < 38) cell -= 8;
    }
    if (edge & RIGHT) {
        cell = (cell&~7u) | ((cell+1)&7);
        if (cell == 34) cell = 38;
    }
    if (edge & LEFT) {
        cell = (cell&~7u) | ((cell-1)&7);
        if (cell == 37) cell = 33;
    }
    position[1] = cell;
    if (edge & CONFIRM) {
        if (cell == 39) {
            Profile v;
            int kind = decode(&v,code);
            if (!kind) {
                r[ERROR_FLAG] = 1;
                return DENY;
            }
            r[DONE+4*slot] = 1;
            if (kind == 2 || (r[DONE] && r[DONE+4])) r[EXIT_KIND] = kind;
            return ACCEPT;
        }
        if (cell < 32 || cell == 38) {
            r[ERROR_FLAG] = 0;
            if (cell == 38) {
                encode(code,r,slot);
                *position = 0;
            } else {
                code[*position] = alphabet[cell];
                if (*position < 11) ++*position;
            }
            return ACCEPT;
        }
        edge |= cell == 32 ? BACK : NEXT;
    }
    if (edge & NEXT) {
        if (*position >= 11) return DENY;
        ++*position;
        return MOVE;
    }
    if (edge & BACK) {
        if (!*position) return DENY;
        --*position;
        return MOVE;
    }
    return QUIET;
}

int rnr_password_input(JSV10_2Machine *m, uint16_t p1, uint16_t p2) {
    uint8_t *r = m->wram;
    if (r[0x355] != 8) return 0;
    if (r[EXIT_KIND]) {
        if (r[0x35f]) {
            --r[0x35f];
            return QUIET;
        }
        if (r[EXIT_KIND] == 2) {
            r[0x29c] = r[0x26f] = 6;
            r[0xbff] = 1;
            r[0x2a8] = 30;
            r[0x299] = 5;
            r[0x29a] = 0;
            r[0x336] = 2;
            return -2;
        }
        for (unsigned i=0; i<r[0xbff]; ++i) {
            Profile v;
            if (decode(&v,r+FIRST+12*i) != 1) return 0;
            install(m,&v,i);
        }
        r[0x31b] = 1;
        return -1;
    }
    uint16_t pads[2] = {p1,p2};
    int sound = QUIET;
    for (unsigned i=0; i<r[0xbff] && !r[EXIT_KIND]; ++i) {
        uint8_t *held = r+HELD+2*i;
        unsigned edge = pads[i] & ~rnr_resource_word(held);
        held[0] = (uint8_t)pads[i];
        held[1] = pads[i]>>8;
        if (edge && r[0x35f] == 15 && !r[DONE+4*i]) {
            int action = edit(r,i,edge);
            if (action > sound) sound = action;
        }
    }
    if (r[0x35f] < 15) ++r[0x35f];
    return sound;
}

static struct {
    uint8_t scene[256*224], palette[512], cursor[128];
    int ready;
} page;

static int prepare(const uint8_t *store) {
    if (page.ready) return 1;
    if (!rnr_shop_scene(store,0x64,0x19,page.scene,page.palette) ||
        rnr_resource(store,0x66,page.cursor,128) != 128 ||
        rnr_resource(store,0x67,page.palette+384,64) != 64) return 0;
    rnr_shop_label(page.scene,72,16,0,rnr_shop_text(store,0x6b));
    for (unsigned i=0; i<2; ++i) {
        unsigned paint = i ? 5 : 0;
        unsigned pose = i ? 0x8a : 3;
        memcpy(page.palette+256+32*i,RNR_TABLE(store,0x590d+32*paint),32);
        rnr_shop_tile(page.scene,RNR_TABLE(store,0x50000+pose*0x480),6,0,
                      8+190*i,121,48,128+16*i,!i);
    }
    page.ready = 1;
    return 1;
}

int rnr_password_art(uint32_t *rgba, const uint8_t *store, const uint8_t *r) {
    if (!rnr_password_valid(r) || !prepare(store)) return 0;
    uint8_t screen[256*224];
    memcpy(screen,page.scene,sizeof screen);
    for (int i=r[0xbff]-1; i>=0; --i) {
        if (r[DONE+4*i]) continue;
        unsigned pos = r[FIELD+2*i], cell = r[FIELD+2*i+1];
        unsigned bank = 192+16*i;
        rnr_shop_tile(screen,page.cursor,2,0,102+8*(pos+pos/4),30+24*i,16,bank,0);
        rnr_shop_tile(screen,page.cursor,2,0,63+16*(cell%8),110+16*(cell/8),16,bank,0);
    }
    /* Text sits above both cursors even when they occupy the same key. */
    for (unsigned i=0; i<r[0xbff]; ++i) {
        unsigned y = 32+24*i;
        char code[15];
        format(code,r+FIRST+12*i);
        rnr_shop_label(screen,32,y,0,i ? "PLAYER 2" : "PLAYER 1");
        rnr_shop_label(screen,104,y,0,code);
    }
    rnr_shop_label(screen,64,112,0,rnr_shop_text(store,0x6a));
    if (r[ERROR_FLAG]) rnr_shop_label(screen,64,72,0,rnr_shop_text(store,0x86));
    rnr_shop_rgba(rgba,screen,page.palette,r[0x35f]);
    return 1;
}
