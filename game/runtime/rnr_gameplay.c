#include "rnr_gameplay.h"
#include "rnr_rom_audit.h"
#include "rnr_roster.h"
#include <string.h>

/* Pack kind 5, id 1. All fields are unsigned bytes. Money is in thousands
   of dollars, qualifying scores in hundreds of points. */
enum {
    CASH = 0, PRIZES = 1, VEHICLES = 5, PARTS = 10, EQUIPMENT = 22,
    MODELS = 30, HEROES = RNR_GAMEPLAY_HEROES, QUALIFY = 115, DIFFICULTY = 127,
    UPGRADES = 128, HEALTH = RNR_GAMEPLAY_HEALTH
};

int rnr_gameplay_valid(const uint8_t *g) {
    static const unsigned stat_min[] = {28, 96, 128, 2, 16};
    static const unsigned stat_max[] = {48, 208, 232, 8, 64};
    static const unsigned bonus_max[] = {4, 24, 16, 3};
    static const unsigned points_max[] = {32, 40, 48, 56, 56, 56};
    static const unsigned upgrade_max[] = {6, 20, 14, 3, 12, 12};
    unsigned i;
    if (!g[CASH] || g[CASH] > 250 || g[DIFFICULTY] > 3) return 0;
    /* Chem VI offers the Dirt Devil, Marauder and Air Blade from race one. */
    if (g[VEHICLES+2] > g[CASH] && g[VEHICLES+3] > g[CASH] && g[VEHICLES+4] > g[CASH])
        return 0;
    for (i = PRIZES; i < VEHICLES; ++i)
        if (g[i] > 99) return 0;
    for (i = VEHICLES; i < MODELS; ++i)
        if (!g[i] || g[i] > 250) return 0;
    for (i = MODELS; i < HEROES; ++i) {
        unsigned stat = (i - MODELS) % 5;
        if (g[i] < stat_min[stat] || g[i] > stat_max[stat]) return 0;
    }
    for (i = HEROES; i < QUALIFY; ++i)
        if (g[i] > bonus_max[(i - HEROES) % 4]) return 0;
    for (i = QUALIFY; i < DIFFICULTY; ++i)
        if (!g[i] || g[i] > points_max[(i - QUALIFY) % RNR_PLANETS]) return 0;
    for (i = UPGRADES; i < RNR_GAMEPLAY_SIZE; ++i) {
        if (g[i] > upgrade_max[(i - UPGRADES) / 4]) return 0;
        if ((i - UPGRADES) % 4) {
            if (g[i] < g[i-1]) return 0;
        } else if (i == HEALTH ? !g[i] : g[i] != 0) return 0;
    }
    return 1;
}

static uint8_t bcd_pair(unsigned n) {
    return (uint8_t)(((n / 10) % 10) * 16 + n % 10);
}

static void price(uint8_t *p, unsigned thousands) {
    p[0] = p[3] = 0;
    p[1] = (uint8_t)((thousands % 10) << 4);
    p[2] = bcd_pair(thousands / 10);
}

void rnr_gameplay_tables(uint8_t *image, const uint8_t *g) {
    /* Dealer rows are grouped by slot, then planet. The shop uses armor
       before tires and indexes equipment by its text, unlike the pack. */
    static const unsigned parts[] = {0, 2, 1, 3};
    static const unsigned equipment[] = {5, 3, 4, 2, 1, 0, 7, 6};
    unsigned i, j;
    for (i = 0; i < 3 * RNR_PLANETS; ++i) {
#ifdef RNR_ROM_AUDIT
        rnr_rom_mark(RNR_DIRECT, 0x929c + i, 1);
#endif
        unsigned model = *RNR_TABLE(image, 0x929c + i);
        if (model < 5) price(RNR_TABLE(image, 0x92ae + 4*i), g[VEHICLES + model]);
    }
    for (i = 0; i < 12; ++i)
        price(RNR_TABLE(image, 0x9b96 + 4*i), g[PARTS + parts[i/3]*3 + i%3]);
    for (i = 0; i < 8; ++i)
        price(RNR_TABLE(image, 0x9bc6 + 4*equipment[i]), g[EQUIPMENT + i]);
    for (i = 0; i < 5; ++i)
        for (j = 0; j < 5; ++j)
            *RNR_TABLE(image, 0x966f8 + 5*j + i) = g[MODELS + 5*i + j];
    memcpy(RNR_TABLE(image, 0xaf0c), g + QUALIFY, 12);
    memcpy(RNR_TABLE(image, 0x96711), g + UPGRADES, 20);
    memcpy(RNR_TABLE(image, 0x213a), g + HEALTH, 4);
    /* The three podium rows store the high BCD word first, including
       an extra entry after the six planets. */
    for (i = 0; i < 3; ++i) {
        uint8_t value[4];
        price(value, g[PRIZES + i]);
        for (j = 0; j <= RNR_PLANETS; ++j) {
            uint8_t *p = RNR_TABLE(image, 0xfeb8 + 28*i + 4*j);
            memcpy(p, value + 2, 2);
            memcpy(p + 2, value, 2);
        }
    }
}

static void pay_fourth(uint8_t *p, unsigned thousands) {
    unsigned i, amount = thousands * 1000;
    for (i = 0; i < 4; ++i) {
        amount += (p[i] >> 4) * 10u + (p[i] & 15u);
        p[i] = bcd_pair(amount);
        amount /= 100;
    }
}

void rnr_gameplay_step(const uint8_t *g, JSV10_2Machine *m) {
    JSCPU *cpu = &m->cpu;
    unsigned width = cpu->p & (JS_P_M | JS_P_X);
    unsigned car = cpu->x;
    uint8_t *r = m->wram;
    if (!rnr_roster_career(r)) return;
    if (cpu->pbr == 0x80u && cpu->pc == 0xe086u && width == (JS_P_M | JS_P_X)) {
        /* The repair pickup computes 6 + 2 * armor directly. Feed the
           same total as grid setup and respawn to the native STA $0EDF,X. */
        if (car < 4 && r[0xdfe + car] < 4)
            cpu->a = (uint16_t)((cpu->a & 0xff00u) | g[HEALTH + r[0xdfe + car]]);
        return;
    }
    if (cpu->pbr == 0x92u && cpu->pc == 0xe61fu && width == (JS_P_M | JS_P_X)) {
        /* Select the AI table only. The career still uses $0336 for progression. */
        if (g[DIFFICULTY]) cpu->a = (uint16_t)((cpu->a & 0xff00u) | (g[DIFFICULTY] - 1u));
        return;
    }
    if (cpu->pbr != 0x81u) return;
    if (!width) {
        /* The two lower podium labels reuse the low word on the second
           push. Supply the high word for prizes of $10,000 or more. */
        if (cpu->pc == 0xfabfu) cpu->a = (uint16_t)(g[PRIZES+1] / 10);
        if (cpu->pc == 0xfaf3u) cpu->a = (uint16_t)(g[PRIZES+2] / 10);
        return;
    }
    if (width != (JS_P_M | JS_P_X)) return;
    if (cpu->pc == 0xac96u && r[0x31b] == 1) {
        /* Before the guest menu banks are cloned. Never reset a continuation. */
        price(r + 0xe06, g[CASH]);
        price(r + 0xe0a, g[CASH]);
    } else if (cpu->pc == 0xabebu && car < 4 && m->rom && m->rom_size == JSV10_2_ROM_SIZE) {
        /* Keep the seven original rows for the selector. Replace their
           effect after the normal lookups, including on extended heroes. */
        static const unsigned stat[] = {0xee5, 0xee9, 0xeed, 0xedb};
        unsigned hero = r[0x29c + car], base, i;
        if (hero >= RNR_ROSTER) return;
        base = rnr_ability(hero);
        for (i = 0; i < 4; ++i) {
            unsigned p = stat[i] + car;
            r[p] = (uint8_t)(r[p] - RNR_BYTE(m->rom, 0xabed + 7*i + base, RNR_DIRECT) + g[HEROES + 4*hero + i]);
        }
        /* Nitro at $80:8E6F caps the boosted speed at 48. */
        if (r[0xee5 + car] > 48) r[0xee5 + car] = 48;
    } else if (cpu->pc == 0xf9c1u && car < r[0xbff] && r[0xc39 + car] == 3 &&
               !r[0xe1c + car] && g[PRIZES+3]) {
        /* Stock settlement skips fourth. Only the first two seats use
           native wallets, the browser settles its extra drivers separately. */
        pay_fourth(r + 0xe06 + 4*car, g[PRIZES+3]);
    }
}
