#include "rnr_hud.h"
#include "rnr_inventory.h"
#include "rnr_vulcan.h"
#include "rnr_dynamite.h"
#include "rnr_grapple.h"
#include "rnr_inferno.h"
#ifdef RNR_INDEPENDENT
#include "rnr_race_host.h"
#include <string.h>
#endif

/* BG3 uses a high-priority font with space as the first character. */
static void label(RnrRaster *r, int x, int y, const char *text) {
    for (; *text; ++text, x += 8) {
        if (*text != ' ') rnr_hud_tile(r, x, y, 0x2000u + (unsigned char)*text - 32u);
    }
}

#ifdef RNR_INDEPENDENT
/* Use the loaded track palette and the same BG3 lettering as the rest
   of the dashboard. Clear replacement IDs as well as the visible pixel,
   so HD vehicle and terrain layers cannot paint over a signal. */
static void rect(RnrRaster *r, int x, int y, int w, int h, unsigned color) {
    for (int j = y; j < y+h; ++j) {
        int k = j*r->width+x;
        for (int i = 0; i < w; ++i, ++k) {
            r->output[k] = r->palette[color];
            r->depth[k] = 11;
            rnr_overlay_cell(r,k,0,UINT16_MAX);
        }
    }
}

static void panel(RnrRaster *r, int x, int y, int w, int h, unsigned accent) {
    rect(r,x+1,y+1,w,h,2);
    rect(r,x,y,w,h,3);
    rect(r,x+1,y+1,w-2,h-2,24);
    rect(r,x+2,y+2,w-4,h-4,25);
    rect(r,x+2,y+2,w-4,1,accent);
}

static void banner(RnrRaster *r, int y, const char *text, unsigned color) {
    int w = 8*(int)strlen(text), x = (r->width-w)/2;
    panel(r,x-6,y-5,w+12,17,color);
    label(r,x,y,text);
}

static void race_signals(RnrRaster *r, const RnrRace *race, int car, int player) {
    const RnrRaceCar *driver = &race->cars[car];
    int mid = r->width/2;
    if (race->paused) {
        /* Only the seat that opened the menu can resume or retire.
           In a P2 solo turn that seat still controls the first car. */
        unsigned owner = race->humans == 1 ? (unsigned)player+1 : race->paused;
        char title[] = "P1 PAUSED";
        title[1] = (char)('0' + owner);
        int top = (r->height-58)/2;
        panel(r,mid-76,top,152,58,8);
        label(r,mid-36,top+6,title);
        rect(r,mid-38,top+17+12*(race->pause_choice != 0),76,11,12);
        label(r,mid-32,top+19,race->pause_choice ? "  RESUME" : "> RESUME");
        label(r,mid-32,top+31,race->pause_choice ? "> RETIRE" : "  RETIRE");
        label(r,mid-60,top+45,"START TO SELECT");
    } else if (race->phase == RACE_GRID || (race->phase == RACE_GREEN && race->tick < 180)) {
        unsigned lit = race->phase == RACE_GRID ?
            (race->countdown > 32 ? 1 : race->countdown > 16 ? 2 : 3) : 0;
        int x = mid-52;
        panel(r,x,47,104,20,lit ? 8 : 6);
        for (unsigned i = 0; i < 3; ++i) {
            unsigned lamp = !lit ? 6 : i < lit ? 14 : 22;
            int at = x+6+12*(int)i;
            rect(r,at,52,10,10,2);
            rect(r,at+1,53,8,8,lamp);
            rect(r,at+2,54,3,1,lamp == 22 ? 3 : 1);
        }
        static const char *const countdown[] = {"GO!", "READY 3", "READY 2", "READY 1"};
        label(r,x+(lit ? 44 : 60),53,countdown[lit]);
    } else if (race->retired & (1u << car)) {
        banner(r,53,"RETIRED",8);
    } else if (!driver->laps || race->phase >= RACE_FINISH) {
        banner(r,53,"RACE FINISHED",6);
    } else if (driver->wrong_way && driver->hp) {
        banner(r,53,"WRONG WAY",14);
    }
}
#endif

static void cell_at(RnrRaster *r, int x, int y, int address) {
    unsigned cell = r->vram[address] | ((unsigned)r->vram[address + 1] << 8);
    if (cell & 0x3ffu) rnr_hud_tile(r, x, y, cell);
}

static void notice(RnrRaster *r, int car, int x, int pickup) {
    /* A fresh pickup takes precedence even if the game is showing another
       message. The last two drivers have no dedicated native message rows. */
    switch (pickup) {
    case 0x3fa: label(r, x, 32, "MONEY POWERUP"); return;
    case 0x3fc: label(r, x, 32, "CHARGE POWERUP"); return;
    case 0x3fe: label(r, x, 32, "ARMOR POWERUP"); return;
    }
    if (car >= 2 || !r->ram[0x13c2 + 2 * car]) return;
    /* $81:DE31 writes the last lap, bonuses and warnings on row 4 or 18.
       Preserve each original cell's palette and flip bits. */
    int start = 0x7800 + 2 * (32 * (4 + 14 * car) + 11);
    for (int i = 0; i < 14; ++i) cell_at(r, x + 8 * i, 32, start + 2 * i);
}

static void equipment(RnrRaster *r, int x, unsigned id, unsigned count) {
    if (id == RNR_MINIGUN || id == RNR_DYNAMITE || id == RNR_GRAPPLE || id == RNR_INFERNO) {
        if (id == RNR_INFERNO) rnr_inferno_draw(r->output,r->width,x,8,15);
        else if (id == RNR_GRAPPLE) rnr_grapple_draw(r->output,r->width,x,8,15);
        else if (id == RNR_DYNAMITE) rnr_dynamite_draw(r->output,r->width,x,8,15);
        else rnr_vulcan_draw(r->output,r->width,x,8,15);
        for (int j=8; j<24; ++j)
            for (int i=x; i<x+16; ++i) {
                r->depth[j*r->width+i]=11;
                rnr_overlay_cell(r,j*r->width+i,0,UINT16_MAX);
            }
        if (count >= 10) rnr_hud_tile(r,x+16,16,0x2010+count/10);
        rnr_hud_tile(r,x+(count >= 10 ? 24 : 16),16,0x2010+count%10);
        return;
    }
    unsigned cell = 0x2040 + 2 * id;
    rnr_hud_tile(r, x, 8, cell);
    rnr_hud_tile(r, x + 8, 8, cell + 1);
    rnr_hud_tile(r, x, 16, cell + 32);
    rnr_hud_tile(r, x + 8, 16, cell + 33);
    rnr_hud_tile(r, x + 16, 16, 0x2010 + count);
}

void rnr_hud(RnrRaster *r, int car, int seats, int x, int y, int max_hp,
             int pickup, int32_t *out) {
    static const char *const names[] = {"P1", "P2", "P3", "P4"};
    static const char *const places[] = {"1ST", "2ND", "3RD", "4TH"};
    const uint8_t *ram = r->ram;
    const int extra = r->width - 256;
    const int center = 88 + extra / 2;
    /* Minimap dots rotate in OAM order. Draw the original map over them. */
    for (int p = 0x1406; p >= 0x13fa; p -= 4) {
        if (ram[p + 1] < 72)
            rnr_sprite(r, ram[p], ram[p + 1], 16, ram[p + 2], ram[p + 3], 0, 0);
    }
    for (int row = 1; row <= 8; ++row)
        for (int col = 1; col <= 8; ++col)
            cell_at(r, 8 * col, 8 * row, 0x7800 + 2 * (32 * row + col));

    int player = seats == 1 && ram[0x33b] ? 1 : car;
    int grid = car < seats && ram[0xbef];
    const char *name = car < seats ? names[player] : "CPU";
    if (r->height == 224 || !grid) label(r, 8, 76, name);
    if (grid) label(r, x + 16, y - ram[0xa45 + car] - 5, name);

    /* Display order matches the pad's X/Y/B layout. Oil counts pairs
       regardless of which button deploys it. */
    static const uint8_t order[] = {0,2,1};
    for (int i = 0; i < 3; ++i) {
        unsigned slot = order[i];
        unsigned id = rnr_equip_decode(slot,ram[0xe33 + car + 4 * slot]);
        int amount = id < RNR_EQUIPMENT_COUNT ? ram[0xe91 + car + 4 * rnr_stock_index(ram,car,id)] : 0;
        out[4+i] = id == RNR_INFERNO ? (amount+RNR_FUEL-1)/RNR_FUEL : id == 2 ? (amount + 1) / 2 : amount;
        out[7+i] = id;
        if (id < RNR_EQUIPMENT_COUNT) equipment(r, center + 32*i, id, out[4+i]);
    }
    if (car < seats) notice(r, car, center, pickup);

    /* Fixed layout shared with the remastered HUD adapter. */
    out[0] = ram[0xef1 + car];
    out[1] = ram[0xefd + car];
    out[2] = ram[0xedf + car];
    out[3] = max_hp < 0 ? 6 + 2 * ram[0xdfe + car] : max_hp;
    out[10] = seats;
    out[11] = grid;
    out[12] = player;
#ifdef RNR_INDEPENDENT
    const RnrRace *race = rnr_running_race();
    if (race) race_signals(r,race,car,player);
#endif
    if (!out[0] && out[1] < 4) {
        label(r, 192 + extra, 8, "FINISH");
        label(r, 204 + extra, 16, places[out[1]]);
        return;
    }
    label(r, 192 + extra, 8, "LAPS");
    rnr_hud_tile(r, 232 + extra, 8, 0x2010 + out[0]);
    unsigned heart = out[2] >= 5 ? 0x2450 : 0x2c50;
    for (int i = 0; i < 6; ++i) {
        int remaining = out[2] - 2 * i;
        unsigned fill = remaining >= 2 ? 2 : remaining > 0 ? 1 : 0;
        rnr_hud_tile(r, 192 + extra + 8 * i, 16, heart + fill);
    }
}
