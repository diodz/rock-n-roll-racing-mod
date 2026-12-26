#include "rnr_garage_art.h"
#include "rnr_flow.h"
#include "rnr_results.h"
#include "rnr_paint.h"
#include "rnr_views.h"
#include "rnr_vulcan.h"
#include "rnr_dynamite.h"
#include "rnr_grapple.h"
#include "rnr_inferno.h"
#include "rnr_inventory.h"
#include "rnr_resource.h"
#include "rnr_roster.h"
#include "rnr_shop_art.h"
#include <stdio.h>
#include <string.h>

/* Only common library graphics are retained. Portrait packs and the
   selected vehicles can change between careers on the same device. */
static struct {
    uint8_t scene[256*224], palette[512], globe[2048], icons[2560];
    int ready;
} hub;

static int prepare(const uint8_t *store) {
    if (hub.ready) return 1;
    if (!rnr_shop_scene(store,0x3b,0x3c,hub.scene,hub.palette) ||
        rnr_resource(store,0x3d,hub.icons,sizeof hub.icons) != sizeof hub.icons ||
        rnr_resource(store,0x3e,hub.palette+384,64) != 64 ||
        rnr_resource(store,0x5c,hub.globe,sizeof hub.globe) != sizeof hub.globe) return 0;
    hub.ready = 1;
    return 1;
}

/* The two faces can belong to any member of the roster, including a
   custom driver who displaced a regular planet rival. */
int rnr_garage_portrait(uint8_t *screen, uint8_t *palette, const uint8_t *store, const RnrAssets *assets,
                    unsigned hero, const uint8_t *obj) {
    RnrDriverCard card;
    if (!rnr_driver_card(&card,store,assets,hero)) return 0;
    unsigned bank = 128 + (obj[3] & 14)*8;
    uint8_t buffer[2048], *colors = palette + bank*2;
    const uint8_t *tiles;
    if (card.driver) {
        tiles = card.driver+30;
        memcpy(colors,card.driver+2078,32);
    } else {
        tiles = assets ? assets->resource[card.portrait] : NULL;
        if (!tiles) {
            if (rnr_resource(store,card.portrait,buffer,sizeof buffer) != sizeof buffer) return 0;
            tiles = buffer;
        }
        if (assets && assets->resource[card.palette]) memcpy(colors,assets->resource[card.palette],32);
        else if (rnr_resource(store,card.palette,colors,32) != 32) return 0;
    }
    rnr_shop_tile(screen,tiles,8,0,obj[0],obj[1],64,bank,obj[3]&64);
    return 1;
}

void rnr_garage_sprites(uint8_t *sprites, const uint8_t *r, unsigned frame) {
    /* The hub initializes the alignment of each face separately. Keep
       those offsets identical in the native and HD portrait layers. */
    memcpy(sprites,r+0x13fa,21*4);
    unsigned flip = frame/4%24 <= 12 ? 64 : 0;
    sprites[15] = (uint8_t)(0x36|flip);
    sprites[31] = (uint8_t)(0x35|flip);
}

static int vehicle(uint8_t *screen, uint8_t *palette, const uint8_t *store,
                   const uint8_t *obj, unsigned model, unsigned paint, unsigned frame, int player) {
    if (!rnr_model_valid(model) || paint > 9) return 0;
    unsigned bank = 128 + (obj[3]&14)*8, pose = frame/4%24;
    if (pose > 12) pose = 24-pose;
    if (model == RNR_HATCH)
        return rnr_hatch_sprite(screen,palette,bank,obj[0]+8,obj[1]+8,paint,pose,obj[3]&64);
    uint8_t *ramp = palette + bank*2;
    rnr_paint_ramp(ramp,store,paint,player);
    memcpy(ramp+12,RNR_TABLE(store,0x590d+32*model+12),20);
    unsigned offset = 0x50000 + (45*model + pose)*0x480;
    rnr_model_menu_car(model,obj[0]+8,obj[1]+8,pose,obj[3]&64,paint,bank);
    rnr_shop_tile(screen,RNR_TABLE(store,offset),6,0,obj[0]+8,obj[1]+8,48,bank,obj[3]&64);
    return 1;
}

static void labels(uint8_t *screen, const uint8_t *store, const uint8_t *r,
                   unsigned player, unsigned slot, unsigned cursor) {
    char line[20], turn[] = "PLAYER 1";
    if (r[0x31c]) {
        rnr_shop_label(screen,88,8,0,"SEL = EXIT");
        rnr_shop_label(screen,88,24,0,rnr_shop_text(store,0x47));
        rnr_shop_label(screen,88,32,0,rnr_shop_text(store,0x49+r[0x299]));
        rnr_shop_label(screen,120,112,0,rnr_shop_text(store,0x85));
        for (unsigned i=0; i<r[0xbff] && i<2; ++i) {
            unsigned n = r[0x2ac+2*i] + 256*r[0x2ad+2*i];
            snprintf(line,sizeof line,"P%u: %X%s",i+1,n,r[0x241+i] ? " OK" : "");
            rnr_shop_label(screen,88,120+8*i,0,line);
        }
        unsigned prompt = r[0x13bb];
        const char *caption = !prompt ? rnr_shop_text(store,0x8e + cursor) :
                              prompt == 1 ? "  QUIT? >NO   YES" : "  QUIT?  NO  >YES";
        rnr_shop_label(screen,24,200,0,caption);
        return;
    }
    turn[7] += (char)player;
    rnr_shop_label(screen,96,8,0,turn);
    unsigned cash = 0;
    for (int i = 3; i >= 0; --i) {
        unsigned pair = r[0x13bb+i];
        cash = cash*100 + (pair>>4)*10 + (pair&15);
    }
    rnr_shop_label(screen,88,24,0,rnr_shop_text(store,0x1f));
    rnr_shop_money(line,cash);
    rnr_shop_label(screen,88,32,0,line);
    rnr_shop_label(screen,88,56,0,rnr_shop_text(store,0x49+r[0x299]));
    unsigned single = rnr_flow_single(r);
    if (single) {
        snprintf(line,sizeof line,"WORLD %u/%u",r[0x299]+1u,rnr_results_worlds(r[0x336]));
        rnr_shop_label(screen,88,64,0,line);
    } else rnr_shop_label(screen,88,64,0,r[0x29a] ? "DIVISION B" : "DIVISION A");
    rnr_shop_label(screen,88,80,0,single ? "NEXT RACE" : rnr_shop_text(store,0x3f));
    snprintf(line,sizeof line,"%2u OF %u",r[0x29b]+single,(unsigned)RNR_BUS_DATA(store,0x29e + r[0x299]));
    rnr_shop_label(screen,96,88,0,line);
    rnr_shop_label(screen,128,112,0,rnr_shop_text(store,0x85));
    snprintf(line,sizeof line,"NEED:%4u",100u*r[0x2ab]);
    rnr_shop_label(screen,88,120,0,line);
    snprintf(line,sizeof line,"HAVE:%4u",100u*r[0x2a8+slot]);
    rnr_shop_label(screen,88,128,0,line);
    rnr_shop_label(screen,24,200,0,rnr_shop_text(store,0x56+cursor));
}

int rnr_garage_art(uint32_t *rgba, const uint8_t *store, const RnrAssets *assets,
                   const uint8_t *r, unsigned player, unsigned rival,
                   unsigned cursor, unsigned frame) {
    if (!rgba || !store || !r || player > 3 || cursor > 4 || r[0x299] >= RNR_PLANETS ||
        !prepare(store)) return 0;
    uint8_t screen[256*224], palette[512], sprites[21*4];
    memcpy(screen,hub.scene,sizeof screen);
    memcpy(palette,hub.palette,sizeof palette);
    rnr_garage_sprites(sprites,r,frame);
    unsigned slot = r[0x33c]&1;
    if (rnr_resource(store,0x5d+r[0x299],palette+256,32) != 32) return 0;
    rnr_shop_tile(screen,hub.globe,8,0,sprites[0],sprites[1],64,128,0);
    if (!rnr_garage_portrait(screen,palette,store,assets,r[0x29c+slot],sprites+8) ||
        !rnr_garage_portrait(screen,palette,store,assets,rival,sprites+4)) return 0;
    rnr_model_menu_begin(screen);
    if (!vehicle(screen,palette,store,sprites+12,r[0x2a0+slot],r[0x2a2+slot],frame,1) ||
        !vehicle(screen,palette,store,sprites+28,r[0xdf4],r[0xe2f],frame,r[0x31c] && r[0xbff]==2)) return 0;
    rnr_model_menu_end(screen);

    /* Each gauge slides two adjacent sprites beneath the raised metal
       frame. Only the rightmost 4 pixels per installed charge are exposed. */
    for (unsigned row = 0; row < 3; ++row) {
        int right = sprites[(9+row*2)*4]+16;
        if (right < 217 || right > 245 || (right-213)%4) continue;
        int y = 160+row*20;
        for (int x = right-8; x >= 209; x -= 8)
            rnr_shop_tile(screen,hub.icons,16,0x28,x,y,8,192,0);
        if ((right-213)%8) for (int j = 0; j < 8; ++j) {
            unsigned at = (y+j)*256+209;
            memcpy(screen+at,hub.scene+at,4);
        }
    }
    for (unsigned i = 4; i <= 20; ++i) {
        if (i >= 7 && i <= 13) continue;
        if (i >= 14 && (r[0x2d0] != 2 || player >= 2 || frame >= 136 || frame%52 >= 32)) continue;
        const uint8_t *obj = sprites + i*4;
        if (obj[2] < 0x20 || obj[2] > 0x5e) continue;
        rnr_shop_tile(screen,hub.icons,16,obj[2]-0x20,obj[0],obj[1],16,
                      128+(obj[3]&14)*8,obj[3]&64);
    }
    static const unsigned borders[] = {0x2d,0x6c,0x6d,0x6e,0x2f};
    for (unsigned i=0; i<5; ++i) {
        if (!r[0x31c] && i != cursor) continue;
        unsigned color = 0x2529;
        if (frame%30 < 10) {
            if (!r[0x31c] || (r[0x13b9] == i && !r[0x241])) color = 0x03ff;
            if (r[0x31c] && r[0xbff] == 2 && r[0x13ba] == i && !r[0x242])
                color = color == 0x03ff ? 0x7fff : 0x001f;
        }
        palette[2*borders[i]] = (uint8_t)color;
        palette[2*borders[i]+1] = (uint8_t)(color>>8);
    }
    labels(screen,store,r,player,slot,cursor);
    rnr_model_menu_finish(screen,palette,r[0x35f]&15);
    rnr_shop_rgba(rgba,screen,palette,r[0x35f]&15);
    for (unsigned i=4; i<7; ++i) {
        const uint8_t *obj = sprites+4*i;
        if (obj[2] == 255) rnr_vulcan_icon(rgba,obj[0],obj[1],r[0x35f]&15);
        if (obj[2] == RNR_DYNAMITE_SOCKET) rnr_dynamite_draw(rgba,256,obj[0],obj[1],r[0x35f]&15);
        if (obj[2] == RNR_INFERNO_SOCKET) rnr_inferno_draw(rgba,256,obj[0],obj[1],r[0x35f]&15);
        else if (obj[2] == RNR_GRAPPLE_SOCKET) rnr_grapple_draw(rgba,256,obj[0],obj[1],r[0x35f]&15);
    }
    return 1;
}
