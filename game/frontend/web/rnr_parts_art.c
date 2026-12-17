#include "rnr_shop.h"
#include "rnr_paint.h"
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
    unsigned model = r[0xdf5], start = rnr_part_index(store,model,0);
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
            obj[2] = RNR_BUS_DATA(store,0x9b8e + id);
            obj[3] = RNR_BUS_DATA(store,0x9b86+id);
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
        unsigned kind = rnr_part_kind(store,index), level = rnr_part_level(r,kind);
        unsigned label = kind < 4 ? 0 : rnr_gear_label(r,kind);
        unsigned item = kind < 4 ? 0x23+4*kind+level : 0x34+label;
        int full = level >= rnr_part_limit(r,shop->player,kind);
        unsigned next = full ? 0x5f : kind < 4 ? item+1 : 0x61+label;
        rnr_shop_label(screen,104,32,0,rnr_shop_text(store,item));
        rnr_shop_label(screen,104,48,0,rnr_shop_text(store,kind<4 ? 0x5d : label>=6 ? 0x60 : 0x5e));
        rnr_shop_label(screen,104,56,0,rnr_shop_text(store,next));
        if (!full) {
            rnr_shop_money(cash,rnr_part_price(r,kind));
            rnr_shop_label(screen,104,64,0,cash);
        }
    }
}

int rnr_parts_art(uint32_t *rgba, const uint8_t *store, const uint8_t *r) {
    return rnr_parts_view(rgba,store,r,rnr_shop());
}

int rnr_parts_view(uint32_t *rgba, const uint8_t *store, const uint8_t *r, const RnrShop *shop) {
    if (!prepare(store,r[0xdf5])) return 0;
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
    /* The parts sheet has four 32px merchant quadrants and an EXIT
       sign. They sit behind the cursor, outside the HD equipment masks. */
    for (unsigned i=0; i<4; ++i)
        rnr_shop_tile(screen,art.icons[1],16,0x80+4*(i&1)+64*(i>>1),
                      24+32*(i&1),16+32*(i>>1),32,176,0);
    unsigned exit = rnr_part_index(store,r[0xdf5],0);
    rnr_shop_tile(screen,art.icons[1],16,0x8c,RNR_BUS_DATA(store,0x9a7e + exit),
                  RNR_BUS_DATA(store,0x9aa3+exit),32,144,0);
    rnr_parts_sprites(sprites,store,r);
    for (unsigned i=0; i<7; ++i) {
        const uint8_t *obj = sprites+4*(14+i);
        if (obj[1] >= 224) continue;
        rnr_shop_tile(screen,art.icons[i>=4],16,obj[2],obj[0],obj[1],32,128+((obj[3]&14)<<3),0);
        if (i < 4) continue;
        unsigned remaining = rnr_part_level(r,i);
        for (unsigned j=0; j<4; ++j) {
            unsigned lit = remaining > 2 ? 2 : remaining;
            unsigned tile = (j==3 ? 0xdc : 0xcc) + lit;
            rnr_shop_tile(screen,art.icons[1],16,tile,obj[0]+1+j*6,obj[1]+25,8,144,0);
            remaining -= lit;
        }
    }
    unsigned index = rnr_part_index(store,r[0xdf5],shop->cursor);
    if (shop->ticks%30 < 20) {
        unsigned x = RNR_BUS_DATA(store,0x9a7e + index), y = RNR_BUS_DATA(store,0x9aa3+index);
        rnr_shop_tile(screen,art.icons[1],16,shop->cursor ? 0x88 : 0xc8,x,y,32,240,0);
    }
    description(screen,store,r,index,shop);
    rnr_shop_rgba(rgba,screen,palette,r[0x35f]&15);
    return 1;
}
