#include "rnr_results_art.h"
#include "rnr_career.h"
#include "rnr_garage_art.h"
#include "rnr_podium.h"
#include "rnr_roster.h"
#include "rnr_session.h"
#include "rnr_shop_art.h"
#include <string.h>

/* Cache the medals and panels only. Rebuild the variable portions even
   on the first presentation after restoring another race or ruleset. */
static struct {
    uint8_t panel[256*224], palette[512];
    int ready;
} podium;

static int slide(unsigned rank, unsigned frame) {
    unsigned start = rnr_podium_start(rank);
    unsigned elapsed = frame > start ? frame-start : 0;
    int distance = elapsed < 32 ? (32-(int)elapsed)*8 : 0;
    return rank == 1 ? -distance : distance;
}

static void portrait_pos(uint8_t *obj, unsigned rank, unsigned frame, int offset) {
    /* The sprite crosses the last step one tick after the background on
       the two lower panels. Move in panel space so negative coordinates
       clip against the left edge of the screen without wrapping. */
    static const int moving[] = {9,176,17};
    static const int stop[] = {8,184,8};
    int x = frame < rnr_podium_start(rank)+32+(rank != 0) ? moving[rank] : stop[rank];
    x += offset;
    obj[0] = x >= 256 || x <= -64 ? 128 : (uint8_t)x;
    obj[1] = (uint8_t)(8+72*rank);
    obj[2] = (uint8_t)(rank == 1 ? 8 : rank == 2 ? 128 : 0);
    obj[3] = (uint8_t)(0x30+rank*2);
}

void rnr_results_sprites(uint8_t *sprites, unsigned frame) {
    for (unsigned rank = 0; rank < 3; ++rank)
        portrait_pos(sprites+4*rank,rank,frame,slide(rank,frame));
}

static int card(uint8_t *screen, uint8_t *palette, const uint8_t *store,
                const RnrAssets *assets, unsigned rank, unsigned hero,
                unsigned player, unsigned prize, unsigned frame) {
    RnrDriverCard driver;
    uint8_t obj[4];
    portrait_pos(obj,rank,frame,0);
    if (!rnr_driver_card(&driver,store,assets,hero) ||
        !rnr_garage_portrait(screen,palette,store,assets,hero,obj)) return 0;
    unsigned x = rank == 1 ? 56 : 80, y = 24+72*rank;
    if (player) {
        char number[] = "0";
        number[0] += (char)player;
        rnr_shop_label(screen,x,y,0,rnr_shop_text(store,0));
        rnr_shop_label(screen,x+56,y,0,number);
    }
    rnr_shop_label(screen,x,y+(player ? 8 : 0),0,driver.name);
    rnr_shop_label(screen,x,y+24,0,rnr_shop_text(store,0x83));
    rnr_shop_label(screen,x,y+32,0,rnr_shop_text(store,0x84));
    unsigned value = x + (rank == 1 ? 56 : 64);
    static const char points[][4] = {"400","200","100"};
    rnr_shop_label(screen,value+8,y+24,0,points[rank]);
    char cash[16];
    rnr_shop_money(cash,prize);
    rnr_shop_label(screen,value,y+32,0,cash);
    return 1;
}

int rnr_results_art(uint32_t *rgba, const uint8_t *store, const RnrAssets *assets,
                    const uint8_t *r, const int8_t drivers[4], unsigned frame,
                    unsigned humans, unsigned retired) {
    if (!rgba || !store || !r || !drivers || humans > 4 || !rnr_career_podium(r)) return 0;
    if (!podium.ready) {
        if (!rnr_shop_scene(store,0x84,0x19,podium.panel,podium.palette)) return 0;
        podium.ready = 1;
    }
    uint8_t screen[256*224], palette[512];
    memcpy(screen,podium.panel,sizeof screen);
    memcpy(palette,podium.palette,sizeof palette);
    for (unsigned car = 0; car < 4; ++car) {
        unsigned rank = r[0xc39+car];
        if (rank >= 3) continue;
        unsigned player = car < humans ? (r[0x33b] ? 2 : car+1) : 0;
        int quit = player && (car < 2 ? r[0xe1c+car] : (retired >> car)&1);
        unsigned prize = quit ? 0 : rnr_session_rules()->prizes[rank];
        if (!card(screen,palette,store,assets,rank,drivers[car],player,prize,frame)) return 0;
        int dx = slide(rank,frame);
        if (!dx) continue;
        /* The top card includes the eight-pixel outer border. Second
           place scrolls from the opposite side of the other cards. */
        for (unsigned y = rank ? 8+72*rank : 0; y < 80+72*rank; ++y) {
            uint8_t *row = screen+256*y;
            if (dx > 0) {
                memmove(row+dx,row,256-dx);
                memset(row,0,dx);
            } else {
                memmove(row,row-dx,256+dx);
                memset(row+256+dx,0,-dx);
            }
        }
    }
    rnr_shop_rgba(rgba,screen,palette,r[0x35f]&15);
    return 1;
}
