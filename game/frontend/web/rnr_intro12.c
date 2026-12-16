#include "rnr_intro12.h"
#include "rnr_opening_art.h"
#include "rnr_resource.h"
#include "rnr_shop_art.h"
#include <string.h>

enum { PIXELS = 256*224 };

/* Rebuild each splash from the verified library on first use. The cache
   contains no timing state, so an arbitrary restore can draw immediately. */
static int splash(uint32_t *rgba, const uint8_t *store, unsigned index, unsigned age) {
    static uint8_t screen[PIXELS], palette[512];
    static unsigned cached;
    unsigned id = index ? 0x75 : 0x38;
    if (cached != id) {
        uint8_t tiles[8192], map[2048];
        unsigned bytes = index ? 8192 : 4512, colors = index ? 64 : 32;
        cached = 0;
        memset(screen,0,sizeof screen);
        memset(palette,0,sizeof palette);
        if (rnr_resource(store,id,tiles,sizeof tiles) != bytes ||
            rnr_resource(store,id+1,map,sizeof map) != sizeof map ||
            rnr_resource(store,id+2,palette,sizeof palette) != colors ||
            !rnr_shop_layer(screen,tiles,bytes,map,-1)) return 0;
        palette[0] = palette[1] = 0;
        cached = id;
    }
    unsigned light = age < 15 ? age : age > 195 ? 210-age : 15;
    rnr_shop_rgba(rgba,screen,palette,light);
    /* The last dim frame blanks the display before the lower rows. */
    if (index && age == 209)
        for (unsigned i=191*256; i<PIXELS; ++i) rgba[i] = 0xff000000u;
    return 1;
}

/* Evaluate the two quarter-pixel acceleration arcs in eighths of a pixel.
   The first impact is at y=128. The second locks the sign onto the menu. */
static int sign_y(unsigned frame) {
    if (frame < 988) return -96;
    if (frame < 1014) {
        int t = (int)frame-988;
        return -83 + (t*(t+39)+4)/8;
    }
    if (frame < 1045) {
        int t = (int)frame-1014;
        return (128*8+t*(t-61)+6)/8;
    }
    return 8;
}

int rnr_intro12(uint32_t *rgba, const uint8_t *store, unsigned frame) {
    if (!rgba || !store || frame > 1045) return 0;
    if (frame >= 779)
        return rnr_title_drop(rgba,store,frame < 793 ? frame-778 : 15,sign_y(frame));
    if (frame >= 158 && frame <= 366) return splash(rgba,store,0,frame-157);
    if (frame >= 396 && frame <= 604) return splash(rgba,store,1,frame-395);
    for (unsigned i=0; i<PIXELS; ++i) rgba[i] = 0xff000000u;
    return 1;
}
