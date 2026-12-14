#include "rnr_hud.h"

/* BG3 uses a high-priority font with space as the first character. */
static void label(RnrRaster *r, int x, int y, const char *text) {
    for (; *text; ++text, x += 8) {
        if (*text != ' ') rnr_hud_tile(r, x, y, 0x2000u + (unsigned char)*text - 32u);
    }
}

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

    /* Read all four drivers directly as at $80:C87D. The prepared display
       counts only cover the first two. The right item 2 counts pairs. */
    int left = ram[0xe33 + car], middle = ram[0xe3b + car], right = ram[0xe37 + car];
    int l = ram[0xe91 + car + 4 * left], m = ram[0xea9 + car + 4 * middle];
    int amount = ram[0xe91 + car + 4 * right];
    int last = right == 2 ? (amount + 1) / 2 : amount;
    equipment(r, center, left, l);
    equipment(r, center + 32, middle + 6, m);
    equipment(r, center + 64, right, last);
    if (car < seats) notice(r, car, center, pickup);

    /* Fixed layout shared with the remastered HUD adapter. */
    out[0] = ram[0xef1 + car];
    out[1] = ram[0xefd + car];
    out[2] = ram[0xedf + car];
    out[3] = max_hp < 0 ? 6 + 2 * ram[0xdfe + car] : max_hp;
    out[4] = l;
    out[5] = m;
    out[6] = last;
    out[7] = left;
    out[8] = middle + 6;
    out[9] = right;
    out[10] = seats;
    out[11] = grid;
    out[12] = player;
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
