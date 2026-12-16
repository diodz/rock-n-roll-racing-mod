#include "rnr_review_art.h"
#include "rnr_resource.h"
#include "rnr_garage_art.h"
#include "rnr_roster.h"
#include "rnr_shop_art.h"
#include <stdio.h>
#include <string.h>

/* The two-screen dock is split by depth. Cache only the immutable
   scenery. Every moving element is derived from the restored frame. */
typedef uint8_t Wall[2][256*224];
static struct {
    Wall rear, front, raised;
    uint8_t palette[512], sheet[8192], captain[2048];
    int ready;
} dock;

static int prepare(const uint8_t *store) {
    if (dock.ready) return 1;
    uint8_t tiles[0x5780], map[0x2000];
    if (!rnr_shop_scene(store,0,0x6b,dock.rear[0],dock.palette) ||
        rnr_resource(store,0x69,tiles,sizeof tiles) != sizeof tiles ||
        rnr_resource(store,0x6a,map,sizeof map) != sizeof map ||
        rnr_resource(store,0x6c,dock.sheet,sizeof dock.sheet) != sizeof dock.sheet ||
        rnr_resource(store,0x6d,dock.palette+256,128) != 128 ||
        rnr_resource(store,0x73,dock.captain,sizeof dock.captain) != sizeof dock.captain ||
        rnr_resource(store,0x74,dock.palette+384,32) != 32) return 0;
    for (unsigned i = 0; i < 2; ++i) {
        const uint8_t *cells = map+0x800*i;
        if (!rnr_shop_layer(dock.rear[i],tiles,sizeof tiles,cells+0x1000,-1) ||
            !rnr_shop_layer(dock.front[i],tiles,sizeof tiles,cells,0) ||
            !rnr_shop_layer(dock.raised[i],tiles,sizeof tiles,cells,1)) return 0;
    }
    dock.ready = 1;
    return 1;
}

static void scroll(uint8_t *screen, const Wall layer, int offset) {
    for (unsigned y = 0; y < 224; ++y) {
        for (unsigned x = 0; x < 256; ++x) {
            unsigned u = (x+(unsigned)offset)&511;
            uint8_t color = layer[u>>8][256*y+(u&255)];
            if (color) screen[256*y+x] = color;
        }
    }
}

static int travel(int frame, int start, int distance) {
    return frame <= start ? 0 : frame >= start+distance ? distance : frame-start;
}

static void launch(uint8_t *screen, int frame) {
    const uint8_t *sheet = dock.sheet;
    int doors = travel(frame,1,62), pan = travel(frame,64,127);
    int shutters = travel(frame,271,101), ignition = frame >= 375;
    int release = travel(frame,375,24), lift = travel(frame,400,181);
    int exhaust = lift+travel(frame,582,32);
    int x = 141-(pan+1)/2+travel(frame,192,77);
    int shake = (frame&1) && frame < 615;
    int front = frame < 374 ? 2*pan : 256-shake;
    int rear = frame < 374 ? 3*pan/2-96 : 94+2*shake;

    /* Pan through the open gates. The camera trembles after ignition. */
    memset(screen,0,256*224);
    scroll(screen,dock.rear,rear);
    scroll(screen,dock.front,front);
    for (int i = 0; i < 2; ++i) {
        rnr_shop_tile(screen,sheet,16,12,240-2*pan,92+32*i-doors,32,144,0);
        rnr_shop_tile(screen,sheet,16,12,240-2*pan,156+32*i+doors,32,144,0);
    }
    for (int i = 0; i < 4; ++i) {
        int gate = 397+26*i-2*travel(frame,64,128);
        rnr_shop_tile(screen,sheet,16,76,gate-shutters,8,32,144,0);
        rnr_shop_tile(screen,sheet,16,76,gate+shutters,80,32,144,0);
    }

    /* The flames sit behind the launch pad. The clamps separate just
       before the ship leaves them, and the rails cross in front. */
    if (ignition) {
        unsigned pose = (unsigned)(frame-373)/4;
        rnr_shop_tile(screen,sheet,16,64+4*(pose%3),163,173-exhaust,32,176,0);
        rnr_shop_tile(screen,sheet,16,64+4*((pose+1)%3),208,173-exhaust,32,176,0);
    }
    rnr_shop_tile(screen,sheet,16,0,x+46,166,32,128,1);
    rnr_shop_tile(screen,sheet,16,8,x+32,176,32,128,0);
    rnr_shop_tile(screen,sheet,16,0,x,166,32,128,0);
    rnr_shop_tile(screen,sheet,16,128,x+7+ignition,117-lift,64,176,0);
    rnr_shop_tile(screen,sheet,16,4,x+46+release+2*ignition,149,32,128,1);
    rnr_shop_tile(screen,sheet,16,4,x-release,149,32,128,0);
    scroll(screen,dock.raised,front);
    rnr_shop_tile(screen,dock.captain,8,0,24-2*pan,16,64,192,0);
}

static void scores(uint8_t *screen, const uint8_t *r, const RnrReview *v, int left) {
    unsigned compact = v->humans > 2;
    char line[16];
    /* Reclaim the two blank lines for P3 and P4. */
    rnr_shop_label(screen,16-left,136,0,"SCORE NEEDED\r TO ADVANCE");
    snprintf(line,sizeof line,"%5u",100u*r[0x2ab]);
    rnr_shop_label(screen,40-left,compact ? 152 : 160,0,line);
    rnr_shop_label(screen,56-left,compact ? 160 : 176,0,"SCORE");
    for (unsigned i = 0; i < v->humans; ++i) {
        unsigned y = (compact ? 168 : 184) + i*8;
        unsigned port = v->humans == 1 && r[0x33b] ? 1 : i;
        snprintf(line,sizeof line,"P%u:",port+1);
        rnr_shop_label(screen,24-left,y,0,line);
        snprintf(line,sizeof line,"%5u",100u*v->points[i]);
        rnr_shop_label(screen,56-left,y,0,line);
    }
}

int rnr_review_art(uint32_t *rgba, const uint8_t *store, const RnrAssets *assets,
                   const uint8_t *r, const RnrReview *v) {
    (void)assets;
    if (!rgba || !store || !r || !v || !v->humans || v->humans > 4 || !prepare(store)) return 0;
    uint8_t screen[256*224], palette[512];
    int frame = v->page == REVIEW_LAUNCH ? v->frame : 0;
    launch(screen,frame);
    memcpy(palette,dock.palette,sizeof palette);
    unsigned message = rnr_review_message(v,r);
    int left = 2*travel(frame,64,127);
    if (left < 240) {
        scores(screen,r,v,left);
        rnr_shop_label(screen,104-left,24,0,rnr_shop_text(store,message == 0x44 ? 0x5c : 0xa6));
        rnr_shop_label(screen,104-left,40,0,rnr_shop_text(store,message));
    }
    if (message == 0x51) {
        /* Keep both answers legible during the blink. Indicate which
           player's input is needed when the two drivers split. */
        char port[] = "P1:";
        port[1] += (char)v->player;
        memcpy(palette+416,palette,8);
        memcpy(palette+418,palette+(v->frame%45 < 11 ? 8 : 6),2);
        rnr_shop_label(screen,104,56,0,port);
        rnr_shop_label(screen,136,56,v->cursor ? 0 : 208,rnr_shop_text(store,0x54));
        rnr_shop_label(screen,184,56,v->cursor ? 208 : 0,rnr_shop_text(store,0x53));
    }
    if (v->cursor || message == 0x51) memcpy(palette+218,palette+58,2);
    if (v->page == REVIEW_MANUAL && (v->frame+16)%30 < 11)
        memcpy(palette+(v->cursor ? 218 : 58),palette+6,2);
    rnr_shop_rgba(rgba,screen,palette,r[0x35f]&15);
    return 1;
}

/* The Hall of Heroes has a dedicated sheet of seated drivers. Use the
   regular card for guest drivers and user-supplied portrait overrides. */
int rnr_champion_art(uint32_t *rgba, const uint8_t *store, const RnrAssets *assets,
                     unsigned hero, unsigned light) {
    RnrDriverCard card;
    if (!rgba || !rnr_driver_card(&card,store,assets,hero)) return 0;
    uint8_t screen[256*224], palette[512], tiles[0x4000], map[0x1000];
    if (!rnr_shop_scene(store,0,0x8e,screen,palette) ||
        rnr_resource(store,0x8c,tiles,sizeof tiles) != 0x3180 ||
        rnr_resource(store,0x8d,map,sizeof map) != sizeof map ||
        !rnr_shop_layer(screen,tiles,0x3180,map,-1) ||
        rnr_resource(store,0x8a,tiles,sizeof tiles) != 0x2160 ||
        rnr_resource(store,0x8b,map,sizeof map) != sizeof map ||
        !rnr_shop_layer(screen,tiles,0x2160,map,-1)) return 0;
    memmove(screen+36*256,screen,(224-36)*256);
    memset(screen,0,36*256);
    if (hero < RNR_HEROES && !(assets && (assets->resource[card.portrait] ||
                                          assets->resource[card.palette]))) {
        if (rnr_resource(store,0x8f,tiles,sizeof tiles) != sizeof tiles ||
            rnr_resource(store,0x90,palette+256,224) != 224) return 0;
        unsigned tile = (hero/2)*128 + (hero&1)*8;
        rnr_shop_tile(screen,tiles,16,tile,24,60,64,128+hero*16,0);
    } else {
        /* Frame full portraits above the desk, clear of the welcome text. */
        const uint8_t obj[] = {8,44,0,0x30};
        if (!rnr_garage_portrait(screen,palette,store,assets,hero,obj)) return 0;
    }
    rnr_shop_label(screen,72,40,0,rnr_shop_text(store,0xa8));
    unsigned len = (unsigned)strlen(card.name);
    while (len && card.name[len-1] == ' ') card.name[--len] = 0;
    rnr_shop_label(screen,96,6,0,"CHAMPION");
    rnr_shop_label(screen,128-4*len,19,48,card.name);
    rnr_shop_rgba(rgba,screen,palette,light);
    return 1;
}
