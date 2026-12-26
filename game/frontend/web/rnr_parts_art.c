#include "rnr_shop.h"
#include "rnr_flow.h"
#include "rnr_paint.h"
#include "rnr_views.h"
#include "rnr_inventory.h"
#include "rnr_dynamite.h"
#include "rnr_grapple.h"
#include "rnr_inferno.h"
#include "rnr_resource.h"
#include <string.h>

/* The five chassis share the dashboard, with a different 8-plane car
   sheet and socket layout. Keep one decoded backdrop per worker. */
static struct {
    uint8_t scene[256*224], palette[512], paint[160], icons[2][8192];
    unsigned model;
    int ready;
} art;

static int prepare(const uint8_t *store, unsigned model) {
    if (model >= 5) return 0;
    if (art.ready && art.model == model) return 1;
    art.ready = 0;
    uint8_t map[2048], tiles[0x28c0+0x41c0];
    unsigned length = rnr_resource(store,0x26+model,tiles+0x28c0,0x41c0);
    if (!length || !rnr_shop_scene(store,0,0x21,art.scene,art.palette) ||
        rnr_resource(store,0x20,tiles,0x28c0) != 0x28c0 ||
        rnr_resource(store,0x2b+model,map,sizeof map) != sizeof map ||
        rnr_resource(store,0x25,art.paint,sizeof art.paint) != sizeof art.paint ||
        rnr_resource(store,0x24,art.palette+256,256) != 256 ||
        rnr_resource(store,0x22,art.icons[0],8192) != 8192 ||
        rnr_resource(store,0x23,art.icons[1],8192) != 8192) return 0;
    for (unsigned y=0; y<224; ++y) {
        for (unsigned x=0; x<256; ++x) {
            unsigned cell = rnr_resource_word(map+64*(y>>3)+2*(x>>3));
            unsigned offset = (cell&1023)*64;
            if (offset+64 > 0x28c0+length) return 0;
            const uint8_t *line = tiles+offset+2*((cell&0x8000) ? 7-(y&7) : y&7);
            unsigned shift = (cell&0x4000) ? x&7 : 7-(x&7), color = 0;
            for (unsigned p=0; p<8; ++p)
                color |= ((line[(p>>1)*16+(p&1)]>>shift)&1)<<p;
            art.scene[256*y+x] = color;
        }
    }
    art.model = model;
    art.ready = 1;
    return 1;
}

static unsigned row(unsigned kind) {
    static const uint8_t rows[] = {0,2,1,3,4,5,6};
    return rows[kind];
}

/* Produce the exact poses used by the HD part masks, even on the very
   first presentation after rewind. Unavailable sockets stay off screen. */
void rnr_parts_sprites(uint8_t *sprites, const uint8_t *store, const uint8_t *r) {
    for (unsigned i=14; i<21; ++i) sprites[4*i+1] = 224;
    unsigned model = rnr_chassis(r[0xdf5]), start = rnr_part_index(store,model,0);
    unsigned end = rnr_part_index(store,model+1,0);
    for (unsigned i=start+1; i<end; ++i) {
        unsigned kind = rnr_part_kind(store,i);
        uint8_t *obj = sprites+4*(14+row(kind));
        obj[0] = RNR_BUS_DATA(store,0x9a7e + i);
        obj[1] = RNR_BUS_DATA(store,0x9aa3+i);
        if (kind < 4) {
            unsigned level = rnr_part_level(r,kind);
            obj[2] = 64*row(kind)+4*level;
            obj[3] = RNR_BUS_DATA(store,0x9b82+level);
        } else {
            unsigned id = rnr_gear_label(r,kind);
            obj[2] = id == RNR_INFERNO ? RNR_INFERNO_SOCKET :
                     id == RNR_GRAPPLE ? RNR_GRAPPLE_SOCKET :
                     id == RNR_DYNAMITE ? RNR_DYNAMITE_SOCKET :
                     id == RNR_MINIGUN ? 255 : RNR_BUS_DATA(store,0x9b8e + id);
            obj[3] = id >= 8 ? 0 : RNR_BUS_DATA(store,0x9b86+id);
        }
    }
}

static void description(uint8_t *screen, const uint8_t *store, const uint8_t *r,
                        unsigned index, const RnrShop *shop) {
    char cash[16];
    if (!r[0x31c]) {
        rnr_shop_label(screen,104,16,0,rnr_shop_text(store,0x1f));
        rnr_shop_money(cash,shop->cash);
        rnr_shop_label(screen,160,16,0,cash);
    }
    if (shop->message == RNR_SHOP_NO_MONEY) {
        rnr_shop_label(screen,104,32,0,rnr_shop_text(store,0xa5));
        rnr_shop_label(screen,104,48,0,rnr_shop_text(store,0x21));
    } else if (!shop->cursor) {
        rnr_shop_label(screen,104,32,0,rnr_shop_text(store,0x5c));
    } else {
        unsigned kind = rnr_part_kind(store,index), level = rnr_upgrade_level(r,shop->player,kind);
        unsigned label = kind < 4 ? 0 : rnr_gear_label(r,kind);
        unsigned item = kind < 4 ? 0x23+4*kind+level : 0x34+label;
        int full = level >= rnr_part_limit(r,shop->player,kind);
        unsigned next = full ? 0x5f : kind < 4 ? item+1 : 0x61+label;
        if (level >= 3 && (kind == 0 || kind == 2) && r[0xdf5] >= 2 && rnr_wheel_skills_active(r)) {
            static const char *const names[2][2] = {
                {"RACING ENGINE","SUPERCHARGER"},{"RACING TIRES","COMPETITION TIRES"}
            };
            const char *current = level == 3 ? rnr_shop_text(store,item) : names[kind/2][level-4];
            rnr_shop_label(screen,104,32,0,current);
            rnr_shop_label(screen,104,48,0,level == 5 ? "FULLY UPGRADED" :
                           !full ? "UPGRADE TO" : level == 3 ? "ON BOGMIRE" : "ON NEW MOJAVE");
            if (level < 5) rnr_shop_label(screen,104,56,0,names[kind/2][level-3]);
        } else if (label == RNR_INFERNO) {
            rnr_shop_label(screen,104,32,0,"INFERNO");
            rnr_shop_label(screen,104,48,0,"HOLD TO SPRAY");
            rnr_shop_label(screen,104,56,0,full ? "MAX CAPACITY" : "1 SEC OF FUEL");
        } else if (label == RNR_MINIGUN) {
            rnr_shop_label(screen,104,32,0,"VULCAN MINIGUN");
            rnr_shop_label(screen,104,48,0,"HOLD TO FIRE");
            rnr_shop_label(screen,104,56,0,full ? "MAX CAPACITY" : "6 MORE ROUNDS");
        } else if (label == RNR_DYNAMITE) {
            rnr_shop_label(screen,104,32,0,"DYNAMITE");
            rnr_shop_label(screen,104,48,0,"2 SECOND FUSE");
            rnr_shop_label(screen,104,56,0,full ? "MAX CAPACITY" : "1 MORE BUNDLE");
        } else if (label == RNR_GRAPPLE) {
            rnr_shop_label(screen,104,32,0,"GRAPPLING HOOK");
            rnr_shop_label(screen,104,48,0,"REEL IN A RIVAL");
            rnr_shop_label(screen,104,56,0,full ? "MAX CAPACITY" : "1 MORE HOOK");
        } else {
            rnr_shop_label(screen,104,32,0,rnr_shop_text(store,item));
            rnr_shop_label(screen,104,48,0,rnr_shop_text(store,kind<4 ? 0x5d : label>=6 ? 0x60 : 0x5e));
            rnr_shop_label(screen,104,56,0,rnr_shop_text(store,next));
        }
        if (!full) {
            rnr_shop_money(cash,rnr_part_price(r,shop->player,kind));
            rnr_shop_label(screen,104,64,0,cash);
        }
    }
}

int rnr_parts_art(uint32_t *rgba, const uint8_t *store, const uint8_t *r) {
    return rnr_parts_view(rgba,store,r,rnr_shop());
}

static void socket_frame(uint8_t *screen, unsigned x, unsigned y) {
    if (x > 224 || y > 192) return;
    for (unsigned j = 0; j < 32; ++j) {
        uint8_t *line = screen + (y+j)*256+x;
        memset(line,144+10,32);
        if (j==0 || j==31) memset(line,144+11,32);
        else line[0] = line[31] = 144+11;
    }
}

/* The dashboard icon is 16px. Give its larger shop socket a separate
   three-barrel muzzle, receiver and belt. Use the charge meter palette
   so the cursor, capacity ticks and fade all work like the other parts. */
static void vulcan_socket(uint8_t *screen, unsigned x, unsigned y) {
    static const char art_rows[][29] = {
        "                  2444432   ",
        "                 356666653  ",
        "                 5222222452 ",
        "    345552       5466665243 ",
        "   566666645666654577775253 ",
        "  5542224554555554455554232 ",
        " 45211111243333333222222223 ",
        " 53136663125333334288888223 ",
        " 53130003124666666366666523 ",
        " 42130003123555555344444322 ",
        " 42114341122333333211111222 ",
        " 42111111122555555344444332 ",
        " 43154154122444444333333221 ",
        " 3410010012222222221111121  ",
        "  231111123222222235535531  ",
        "   2333332111111123A423A32  ",
        "    12221         3A423A32  ",
        "                  24312331  ",
        "                   1   1    "
    };
    static const uint8_t colors[] = {10,9,8,7,6,5,4,11,12,13,15};
    if (x > 224 || y > 192) return;
    socket_frame(screen,x,y);
    for (unsigned j = 0; j < sizeof art_rows / sizeof *art_rows; ++j) {
        for (unsigned i = 0; i < 28; ++i) {
            char p = art_rows[j][i];
            if (p >= '0') screen[(y+j+3)*256+x+i+2] = 144+colors[p == 'A' ? 10 : p-'0'];
        }
    }
}

/* Only replace the socket background so the selection cursor and charge
   meter stay in front of the custom colors. */
static void custom_socket(uint32_t *rgba, const uint8_t *screen, const uint8_t *obj, unsigned light) {
    static const char dynamite[22][25] = {
        "..................8.....",
        "...............8..8..8..",
        "...........111..88988...",
        "..........1677188999988.",
        ".........171111.88988...",
        ".........161...8..8..8..",
        ".........181......8.....",
        "...111114781111111......",
        "..144441444443144441....",
        ".1444414333332144431....",
        ".1433214433332143321....",
        ".1433214433332143321....",
        ".1433214433332143321....",
        ".1776667777766677661....",
        ".1665556766665566551....",
        ".1551115555555155111....",
        ".1433214433332143321....",
        ".1433214433332143321....",
        ".1433214433332143321....",
        ".1322214333332132221....",
        "..11111222222211111.....",
        ".......1111111.........."
    };
    static const char grapple[22][25] = {
        "...........11...........",
        "..........1661..........",
        ".........165541.........",
        "........16555421........",
        ".......1655554321.......",
        "......155545443321......",
        "..1..11111554311111..1..",
        "..16.....165431.....61..",
        "..165....155431....651..",
        ".165541..155431..165541.",
        ".1543321.155431.1234541.",
        ".1542111115543111112441.",
        "..15432116554311223441..",
        "...155555555544445541...",
        "....1234444444443321....",
        "......111198871111......",
        ".........198871.........",
        ".........177771.........",
        "........15655431........",
        ".......154311431........",
        "...1155442111431........",
        ".15544411344321........."
    };
    unsigned x = obj[0], y = obj[1];
    int hook = obj[2] == RNR_GRAPPLE_SOCKET;
    const char (*rows)[25] = hook ? grapple : dynamite;
    if (x > 224 || y > 192) return;
    for (unsigned j = 0; j < 22; ++j)
        for (unsigned i = 0; i < 24; ++i) {
            unsigned k = (y+j+2)*256+x+i+5;
            if (obj[2] == RNR_INFERNO_SOCKET) {
                uint32_t color = rnr_inferno_color(rnr_inferno_rows[j*16/22][i*16/24],light);
                if (color && screen[k] == 144+10) rgba[k] = color;
            } else if (rows[j][i] != '.' && screen[k] == 144+10)
                rgba[k] = hook ? rnr_grapple_color(rows[j][i],light) : rnr_dynamite_color(rows[j][i],light);
        }
}

int rnr_parts_view(uint32_t *rgba, const uint8_t *store, const uint8_t *r, const RnrShop *shop) {
    if (!rnr_model_valid(r[0xdf5]) || !prepare(store,rnr_chassis(r[0xdf5]))) return 0;
    uint8_t screen[256*224], palette[512], sprites[84] = {0};
    memcpy(screen,art.scene,sizeof screen);
    memcpy(palette,art.palette,sizeof palette);
    unsigned paint = r[0xe30];
    unsigned ramp = paint < 6 ? RNR_BUS_DATA(store,0x9570+paint) : 255;
    if (ramp <= sizeof art.paint-32) memcpy(palette+32,art.paint+ramp,32);
    else if (paint >= 6 && paint <= 9) {
        /* Interpolate toward black, keeping the two metal highlights. */
        const uint8_t (*shades)[3] = rnr_paint_shades[paint-6];
        for (unsigned i=0; i<14; ++i) {
            unsigned k = i*5/14, s = i*5%14;
            uint8_t rgb[3];
            for (unsigned j=0; j<3; ++j)
                rgb[j] = (shades[k][j]*(14-s)+shades[k+1][j]*s+7)/14;
            rnr_paint_rgb(palette+32+2*i,rgb);
        }
    }
    if (r[0xdf5] == RNR_HATCH && !rnr_hatch_parts(screen,palette,paint)) return 0;
    if (r[0xdf5] != RNR_HATCH) {
        rnr_model_menu_car(r[0xdf5],16,88,-1,0,paint,0);
        rnr_model_menu_end(screen);
    }
    /* The parts sheet has four 32px merchant quadrants and an EXIT
       sign. They sit behind the cursor, outside the HD equipment masks. */
    for (unsigned i=0; i<4; ++i)
        rnr_shop_tile(screen,art.icons[1],16,0x80+4*(i&1)+64*(i>>1),
                      24+32*(i&1),16+32*(i>>1),32,176,0);
    unsigned exit = rnr_part_index(store,rnr_chassis(r[0xdf5]),0);
    rnr_shop_tile(screen,art.icons[1],16,0x8c,RNR_BUS_DATA(store,0x9a7e + exit),
                  RNR_BUS_DATA(store,0x9aa3+exit),32,144,0);
    rnr_parts_sprites(sprites,store,r);
    for (unsigned i=0; i<7; ++i) {
        const uint8_t *obj = sprites+4*(14+i);
        if (obj[1] >= 224) continue;
        if (obj[2] == 255) vulcan_socket(screen,obj[0],obj[1]);
        else if (obj[2] == RNR_DYNAMITE_SOCKET || obj[2] == RNR_GRAPPLE_SOCKET || obj[2] == RNR_INFERNO_SOCKET)
            socket_frame(screen,obj[0],obj[1]);
        else rnr_shop_tile(screen,art.icons[i>=4],16,obj[2],obj[0],obj[1],32,128+((obj[3]&14)<<3),0);
        if (i < 4) continue;
        unsigned remaining = rnr_part_level(r,i);
        for (unsigned j=0; j<4; ++j) {
            unsigned lit = remaining > 2 ? 2 : remaining;
            unsigned tile = (j==3 ? 0xdc : 0xcc) + lit;
            rnr_shop_tile(screen,art.icons[1],16,tile,obj[0]+1+j*6,obj[1]+25,8,144,0);
            remaining -= lit;
        }
    }
    unsigned index = rnr_part_index(store,rnr_chassis(r[0xdf5]),shop->cursor);
    if (shop->ticks%30 < 20) {
        unsigned x = RNR_BUS_DATA(store,0x9a7e + index), y = RNR_BUS_DATA(store,0x9aa3+index);
        rnr_shop_tile(screen,art.icons[1],16,shop->cursor ? 0x88 : 0xc8,x,y,32,240,0);
    }
    description(screen,store,r,index,shop);
    rnr_model_menu_finish(screen,palette,r[0x35f]&15);
    rnr_shop_rgba(rgba,screen,palette,r[0x35f]&15);
    for (unsigned i = 18; i < 21; ++i) {
        const uint8_t *obj = sprites+4*i;
        if (obj[2] == RNR_DYNAMITE_SOCKET || obj[2] == RNR_GRAPPLE_SOCKET || obj[2] == RNR_INFERNO_SOCKET)
            custom_socket(rgba,screen,obj,r[0x35f]&15);
    }
    return 1;
}
