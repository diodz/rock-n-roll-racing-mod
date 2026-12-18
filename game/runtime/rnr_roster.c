#include "rnr_roster.h"
#include "rnr_inventory.h"
#include "rnr_rom_audit.h"
#include "rnr_gameplay.h"
#ifdef RNR_LIBRARY
#include "rnr_fleet.h"
#endif
#include <stdio.h>
#include <string.h>

/* Keep the seven old save IDs. The next six are ordered by planet, then
   Rip and Shred. Only a human gets the matching pair of driving bonuses. */
unsigned rnr_ability(unsigned id) {
    static const uint8_t base[RNR_ROSTER] = {0,1,2,3,4,5,6, 0,1,2,3,4,5, 1,4};
    return id < RNR_ROSTER ? base[id] : 0;
}

uint8_t rnr_voice(const JSV10_2Machine *m, unsigned id) {
    /* Each custom slot owns a command even if no name is recorded. */
    if (id >= RNR_ROSTER && id < RNR_ROSTER + RNR_CUSTOM_LIMIT)
        return (uint8_t)(40 + id - RNR_ROSTER);
    if (id < RNR_HEROES) return RNR_BYTE(m->rom, 0xaf28u + id, RNR_DIRECT);
    if (id < RNR_RIP) return RNR_BYTE(m->rom, 0x4356u + id - RNR_HEROES, RNR_DIRECT);
    return id == RNR_RIP ? 0x19 : 0x1a;
}

static unsigned name_id(unsigned id) {
    if (id >= RNR_ROSTER) return 0x77u; /* reserve the full 15-cell name */
    if (id < RNR_HEROES) return 0x7cu + id;
    return id < RNR_RIP ? 0x73u + id - RNR_HEROES : 0x7au + id - RNR_RIP;
}

static unsigned portrait(unsigned id) {
    if (id >= RNR_ROSTER) return 0x3fu;
    /* Rip and Shred use the same tiles with different palettes. */
    return id < RNR_HEROES ? 0x3fu + id : 0x4du + (id == RNR_SHRED ? RNR_RIP : id) - RNR_HEROES;
}

static unsigned palette(unsigned id) {
    if (id >= RNR_ROSTER) return 0x46u;
    return id < RNR_HEROES ? 0x46u + id : 0x54u + id - RNR_HEROES;
}

int rnr_roster_career(const uint8_t *r) {
    /* $033B routes a solo continuation to P2's controller. */
    return (r[0xbff] == 1 || r[0xbff] == 2) && !r[0x255] && !r[0x31c] &&
           !r[0xf0e] && (r[0xbff] == 1 || !r[0x33b]);
}

static int extended(unsigned id) {
    return id >= RNR_HEROES && id < RNR_ROSTER + RNR_CUSTOM_LIMIT;
}

static const uint8_t *custom(const RnrMods *mods, unsigned id) {
    return id >= RNR_ROSTER && id < rnr_roster_size(mods) ? mods->assets->custom[id - RNR_ROSTER] : NULL;
}

/* Called once, on removal of a pickup by a human. No cooldown or random
   state. The bonus lands in the same rollback bytes as a regular pickup. */
void rnr_roster_pickup(const RnrMods *mods, JSV10_2Machine *m, unsigned car, unsigned tile) {
    uint8_t *r = m->wram;
    if (car >= 4) return;
    const uint8_t *d = custom(mods, r[0x29c + car]);
    if (!d) return;
    unsigned ability = rnr_driver_ability(d);
    if (ability == RNR_PIT_CREW && (tile == 0x3fa || tile == 0x3fc)) {
        unsigned armor = r[0xdfe + car], health = r[0xedf + car], limit = 0;
        if (!health || armor > 3) return;
#ifdef RNR_LIBRARY
        limit = rnr_fleet_hp(rnr_fleet_seat(r,car), armor);
        if (!limit) limit = rnr_model_hp(r[0xdf2 + car],armor);
#endif
        if (!limit) limit = mods->assets->gameplay ?
            mods->assets->gameplay[RNR_GAMEPLAY_HEALTH + armor] : 6u + 2u * armor;
        if (health < limit)
            r[0xedf + car] = (uint8_t)(health + 2 > limit ? limit : health + 2);
    } else if (ability == RNR_RESERVE && (tile == 0x3fa || tile == 0x3fe)) {
        unsigned type = rnr_equip_decode(2,r[0xe3b + car]), slot = car + 4 * rnr_stock_index(r,car,type);
        if (type < RNR_EQUIPMENT_COUNT && r[0xe91 + slot] < r[0xe6f + slot]) ++r[0xe91 + slot];
    }
}

/* The stock loader still decompresses into its fixed scratch buffer. Change
   the completed tile/palette data before the game's own upload. No transient
   resource index is carried between instructions or across a rollback. */
static void install(const RnrMods *mods, JSV10_2Machine *m, unsigned id, unsigned dest) {
    const uint8_t *d = custom(mods,id);
    if (!d) return;
    if (dest == 0x2200) memcpy(m->wram + dest, d + 30, 2048);
    else memcpy(m->wram + dest, d + 2078, 32);
}

/* Match displaced opponents, in roster order, to unused heroes in roster
   order. This is a pure function of the human lineup. A division replay,
   save/load or visit to the garage cannot reroll the boss. During an extra
   player's native turn the second SNES slot is on loan to that player. */
unsigned rnr_roster_rival(const RnrMods *mods, const uint8_t *r, unsigned id) {
    const RnrMenus *u = &mods->menus;
    unsigned i, next = 0;
    uint8_t used[256] = {0};
    used[r[0x29c]] = 1;
    if (r[0xbff] == 2) {
        used[u->turn ? u->bank[0][0] : r[0x29d]] = 1;
        for (i = 2; i < mods->seats; ++i) {
            if (i < u->count) used[u->bank[i-1][0]] = 1;
            else if (mods->profile[i-2].enabled) used[mods->profile[i-2].hero] = 1;
        }
    }
    /* Custom roles are optional. If picked by a human, the ordinary
       opponent returns, with the existing exclusions still in force. */
    for (i = RNR_ROSTER; i < rnr_roster_size(mods); ++i)
        if ((custom(mods,i)[25] & RNR_ROLE_MASK) == id - RNR_HEROES + 1u && !used[i]) return i;
    if (!used[id]) return id;
    for (i = RNR_HEROES; i <= id; ++i) {
        if (!used[i]) continue;
        while (used[next]) ++next;
        if (i == id) return next;
        ++next;
    }
    return id;
}

void rnr_roster_grid(const RnrMods *mods, JSV10_2Machine *m) {
    uint8_t *r = m->wram;
    unsigned car = m->cpu.x, first = r[0xbff], role;
    if (!rnr_roster_career(r) || r[0x299] >= RNR_PLANETS || car >= 4 || car < first ||
        !r[0xe25 + car] || !m->rom || m->rom_size != JSV10_2_ROM_SIZE) return;
    /* A third player occupies the usual boss slot. Give the last computer
       car the boss's identity and vehicle, preserving its AI and paint. */
    if (first == 2 && mods->seats >= 3 && mods->profile[0].enabled) {
        if (car == 2 || (mods->seats == 4 && mods->profile[1].enabled)) return;
        first = 3;
        if (m->cpu.pc == 0x8a82 && m->cpu.y == 8u*r[0x299] + 4u*r[0x29a] + 1u)
            --m->cpu.y;
    }
    if (m->cpu.pc != 0x8a51) return;
    role = car == first ? RNR_HEROES + r[0x299] : RNR_RIP + car - first - 1;
    r[0x20c + car] = rnr_voice(m, rnr_roster_rival(mods, r, role));
}

static unsigned text_start(const uint8_t *rom, unsigned id) {
    unsigned entry = 0xdfb6 + 2 * id;
    return RNR_BYTE(rom, entry, RNR_DIRECT) | ((unsigned)RNR_BYTE(rom, entry+1, RNR_DIRECT) << 8);
}

/* Sixteenths need at most four digits after the decimal point. */
static unsigned points(char *text, unsigned value, unsigned unit) {
    unsigned n = 0, remainder = value % unit;
    text[n++] = '+';
    text[n++] = (char)('0' + value / unit);
    if (remainder) text[n++] = '.';
    while (remainder) {
        remainder *= 10;
        text[n++] = (char)('0' + remainder / unit);
        remainder %= unit;
    }
    text[n] = 0;
    return n;
}

/* Legacy cards keep the original raw increments in the queue and VRAM.
   These bytes participate in saved career hashes. Special abilities share
   the same three rows, combining acceleration and jump if space is tight. */
static void bonus_lines(char lines[3][16], const uint8_t *b, unsigned ability, int display) {
    unsigned n = 0;
    if (b[0] && b[3] && (ability || (b[1] && b[2]))) {
        snprintf(lines[n++], 16, "+%u SPD  +%u TURN", (unsigned)b[0], (unsigned)b[3]);
    } else {
        if (b[0]) snprintf(lines[n++], 16, "+%u TOP SPEED", (unsigned)b[0]);
        if (b[3]) snprintf(lines[n++], 16, "+%u CORNERING", (unsigned)b[3]);
    }
    if (ability && n && b[1] && b[2]) {
        char *row = lines[n++], jump[7];
        unsigned a = points(row, b[1], 16), j = points(jump, b[2], 8);
        if (a + j <= 6) {
            memcpy(row+a, " ACC ", 5);
            memcpy(row+a+5, jump, j);
            memcpy(row+a+5+j, " JMP", 4);
        } else {
            row[a++] = 'A';
            if (a + j <= 13) row[a++] = ' ';
            memcpy(row+a, jump, j);
            row[a+j] = 'J';
        }
    } else if (display) {
        if (b[1]) {
            char *row = lines[n++];
            unsigned count = points(row, b[1], 16);
            if (count == 2) memcpy(row + count, " ACCELERATION", 13);
            else memcpy(row + count, " ACCEL", 6);
        }
        if (b[2]) {
            char *row = lines[n++];
            memcpy(row + points(row, b[2], 8), " JUMPING", 8);
        }
    } else {
        if (b[1]) snprintf(lines[n++], 16, "+%u ACCEL", (unsigned)b[1]);
        if (b[2]) snprintf(lines[n++], 16, "+%u JUMPING", (unsigned)b[2]);
    }
    if (ability) memcpy(lines[n++], ability == RNR_PIT_CREW ? "PIT CREW" : "RESERVE", 8);
    if (!n) memcpy(lines[0], "NO BONUSES", 10);
}

static const uint8_t *edited_bonuses(const uint8_t *rom, const uint8_t *g, unsigned id) {
    if (!g || id >= RNR_ROSTER) return NULL;
    unsigned base = rnr_ability(id);
    const uint8_t *b = g + RNR_GAMEPLAY_HEROES + id * 4;
    for (unsigned i = 0; i < 4; ++i)
        if (b[i] != RNR_BYTE(rom, 0xabed + 7*i + base, RNR_DIRECT)) return b;
    return NULL;
}

#ifdef RNR_LIBRARY
/* Keep original wording and line positions for unedited drivers. The
   native picker has no text queue and never stages a raw bonus value. */
int rnr_driver_card(RnrDriverCard *card, const uint8_t *store, const RnrAssets *assets, unsigned id) {
    if (!card || !store || id >= RNR_ROSTER + RNR_CUSTOM_LIMIT) return 0;
    memset(card, 0, sizeof *card);
    card->globe = id < RNR_HEROES ? id : id < RNR_RIP ? id - RNR_HEROES : 6;
    if (id >= RNR_ROSTER) {
        if (!assets || id - RNR_ROSTER >= assets->custom_count) return 0;
        const uint8_t *d = assets->custom[id - RNR_ROSTER];
        if (!d) return 0;
        card->driver = d;
        memcpy(card->name, d, 15);
        memcpy(card->home, d + 15, 10);
        bonus_lines(card->lines, d + 26, rnr_driver_ability(d), 1);
        return 1;
    }
    card->portrait = portrait(id);
    card->palette = palette(id);
    const uint8_t *name = RNR_TABLE(store, text_start(store, name_id(id)));
    for (unsigned i = 0; i < 15 && name[i]; ++i) card->name[i] = (char)name[i];
    const uint8_t *text = RNR_TABLE(store, text_start(store, 0x11 + rnr_ability(id)));
    if (id < RNR_HEROES) memcpy(card->home, text + 16, 10);
    else if (id < RNR_RIP) {
        const uint8_t *home = RNR_TABLE(store, text_start(store, 0x93 + id - RNR_HEROES));
        for (unsigned i = 0; i < 10 && home[i] && home[i] != 13; ++i) card->home[i] = (char)home[i];
    } else memcpy(card->home, "RIVAL", 5);
    const uint8_t *b = edited_bonuses(store, assets ? assets->gameplay : NULL, id);
    if (b) bonus_lines(card->lines, b, 0, 1);
    else for (unsigned i = 0; i < 3; ++i) memcpy(card->lines[i], text + 27 + i * 16, 15);
    return 1;
}
#endif

static void hero_bonuses(const RnrMods *mods, JSV10_2Machine *m, unsigned id, unsigned first) {
    const uint8_t *driver = custom(mods,id);
    if (!driver && (!mods->assets || !rnr_roster_career(m->wram))) return;
    const uint8_t *b = driver ? driver + 26 : edited_bonuses(m->rom, mods->assets->gameplay, id);
    if (!b) return;
    char lines[3][16] = {{0}};
    bonus_lines(lines, b, driver ? rnr_driver_ability(driver) : 0, 0);
    for (unsigned i = 0; i < 3; ++i) {
        for (unsigned j = 0; j < 15; ++j) {
            char ch = lines[i][j];
            m->wram[0xdb00 + ((first + 27 + 16*i + j) & 1023)] = (uint8_t)(ch ? ch - 32 : 0);
        }
    }
}

/* Select Hero places its three bonus rows in BG3 at column 11. Match the
   actual tiles so a fading or scrolling card never shows the next driver's
   perks early. Unmodified two-bonus cards start with a blank row, including
   the ones with a stock "+1 JUMPING". Olaf already has a full first row
   but neither of the raw labels below. */
unsigned rnr_hero_row(const JSV10_2Ppu *ppu, unsigned y, uint16_t tiles[RNR_HERO_COLUMNS]) {
    enum { FIRST = 0x5e6b * 2, ROW_BYTES = 32 * 2 };
    if (ppu->registers[5] != 9 || ppu->registers[9] != 0x5d) return 0;
    unsigned row = ((y + ppu->bg_scroll[5]) & 255u) / 8u;
    if (row < 19 || row > 21 || ppu->vram[FIRST] != '+' - 32) return 0;
    unsigned addr = FIRST + ROW_BYTES * (row - 19);
    const uint8_t *src = ppu->vram + addr;
    if (src[0] != '+' - 32) return 0;
    char text[RNR_HERO_COLUMNS + 1];
    for (unsigned i = 0; i < RNR_HERO_COLUMNS; ++i) {
        if (src[2*i+1] != 0x30 || src[2*i] > 'Z' - 32) return 0;
        text[i] = (char)(src[2*i] + 32);
    }
    unsigned n = RNR_HERO_COLUMNS;
    while (n && text[n-1] == ' ') --n;
    text[n] = 0;
    if (text[1] < '1' || text[1] > '9') return 0;
    unsigned value = (unsigned)(text[1] - '0'), pos = 2;
    if (text[pos] >= '0' && text[pos] <= '9')
        value = 10 * value + (unsigned)(text[pos++] - '0');
    unsigned unit;
    if (!strcmp(text+pos, " ACCEL") && value <= 24) unit = 16;
    else if (!strcmp(text+pos, " JUMPING") && value <= 16) unit = 8;
    else return 0;

    n = points(text, value, unit);
    const char *label = unit == 8 ? " JUMPING" : n == 2 ? " ACCELERATION" : " ACCEL";
    for (unsigned i = 0; i < RNR_HERO_COLUMNS; ++i) {
        char ch = i < n ? text[i] : *label ? *label++ : ' ';
        tiles[i] = (uint16_t)(0x3000 + ch - 32);
    }
    return addr;
}

/* Edit only the card from JSR $DE80 at $81:A847. At $DEAF the bytes
   are staged but STY $C2 has not published the end of the queue yet.
   Editing after the return would let a VBlank consume the old length
   and mistake the extra cell for another message. */
static void hero_card(const RnrMods *mods, JSV10_2Machine *m, unsigned id) {
    uint8_t *r = m->wram, *q = r + 0xdb00;
    unsigned s = m->cpu.s, end = m->cpu.y;
    unsigned first = (end - 75u) & 1023u, i;
    if (s >= 0x1ffe || r[s+1] != 0x49 || r[s+2] != 0xa8 ||
        end >= 1024 || ((r[0xc2] + 256u*r[0xc3] + 77u) & 1023u) != end) return;
    if (id >= rnr_roster_size(mods) || q[(first+14)&1023] != 13 || q[(end-1)&1023] != 0xdf) return;
    hero_bonuses(mods, m, id, first);
    if (!extended(id)) {
        /* Preserve the exact stock queue length on an unmodified route.
           Only clear the fifteenth cell if Icebone left an E there. */
        unsigned addr = q[(first-2)&1023] | ((unsigned)q[(first-1)&1023] << 8);
        if (m->ppu.vram[(2*(addr+14))&65535] != 'E'-32) return;
    }
    for (i = 75; i > 14; --i) q[(first+i)&1023] = q[(first+i-1)&1023];
    q[(first+14)&1023] = 0;
    if (custom(mods,id)) {
        const uint8_t *d = custom(mods,id);
        for (i = 0; i < 15; ++i) q[(first+i)&1023] = (uint8_t)(d[i]-32);
        for (i = 0; i < 10; ++i) q[(first+17+i)&1023] = (uint8_t)(d[15+i]-32);
    } else if (extended(id)) {
        unsigned name = text_start(m->rom, name_id(id));
        unsigned planet = id < RNR_RIP ? text_start(m->rom, 0x93u + id - RNR_HEROES) : 0;
        for (i = 0; i < 15; ++i) {
            uint8_t ch = RNR_BYTE(m->rom, name, RNR_DIRECT);
            q[(first+i)&1023] = (uint8_t)(ch ? ch - 32 : 0);
            if (ch) ++name;
        }
        for (i = 0; i < 10; ++i) {
            uint8_t ch = planet ? RNR_BYTE(m->rom, planet+i, RNR_DIRECT) : (uint8_t)"RIVAL     "[i];
            if (planet && ch == 13) {
                for (; i < 10; ++i) q[(first+17+i)&1023] = 0;
                break;
            }
            q[(first+17+i)&1023] = (uint8_t)(ch - 32);
        }
    }
    m->cpu.y = (uint16_t)((end+1) & 1023);
}

/* Keep the real ID in the cursor, profile and save. Map each individual
   resource lookup before it indexes a seven-entry cartridge table. */
void rnr_roster_menu(const RnrMods *mods, JSV10_2Machine *m) {
    JSCPU *cpu = &m->cpu;
    const uint8_t *r = m->wram;
    unsigned id = r[0x2b0], planet = r[0x299];
    if (!m->rom || m->rom_size != JSV10_2_ROM_SIZE) return;
    switch (cpu->pc) {
    case 0xa8f6:
        if ((cpu->a & 255u) >= rnr_roster_size(mods)) cpu->p |= JS_P_Z;
        else cpu->p &= (uint8_t)~JS_P_Z;
        break;
    case 0xa909: /* Olaf no longer requires a button chord */
        cpu->p &= (uint8_t)~JS_P_Z;
        break;
    case 0xa943: /* wrap left, then run the usual exclusions */
        cpu->a = (uint16_t)(rnr_roster_size(mods)-1u);
        cpu->pc = 0xa945;
        break;
    case 0xa801: /* shared scrolling globe palette, also used in VS */
        if (!r[0x2d4] && extended(cpu->a))
            cpu->a = (uint16_t)(cpu->a < RNR_RIP ? cpu->a - RNR_HEROES : 6);
        break;
    case 0xa847: if (extended(id)) cpu->a = (uint16_t)(0x11 + rnr_ability(id)); break;
    case 0xdeaf:
        hero_card(mods, m, id);
        if (mods->assets && mods->assets->custom_count) rnr_roster_podium(mods,m);
        break;
    case 0xa85e: case 0xb365: install(mods,m,id,0x2200); break;
    case 0xa86a: install(mods,m,id,0x2120); break;
    case 0xb37b: install(mods,m,id,0x21c0); break;
    case 0xa85a: case 0xb361:
        if (extended(id)) cpu->a = (uint16_t)portrait(id);
        break;
    case 0xa866: case 0xb377:
        if (extended(id)) cpu->a = (uint16_t)palette(id);
        break;
    case 0xaa7b: case 0xb337: case 0xb3c0:
        if (extended(cpu->x)) {
            static const uint8_t offsets[] = {3, 0, 3, 0, 0, 1, 0, 0};
            cpu->x = cpu->x >= RNR_ROSTER ? 4 : offsets[cpu->x - RNR_HEROES];
        }
        break;
    case 0xb3cb:
        if (rnr_roster_career(r) && planet < RNR_PLANETS) {
            unsigned rival = rnr_roster_rival(mods,r,RNR_HEROES + planet);
            if (rival >= RNR_ROSTER)
                cpu->a = (uint16_t)(0xbc + RNR_BYTE(m->rom, 0xb62a+planet, RNR_DIRECT));
            else if (rival < RNR_HEROES)
                cpu->a = (uint16_t)(0xbc + RNR_BYTE(m->rom, 0xb62a+planet, RNR_DIRECT) - RNR_BYTE(m->rom, 0xac09+rival, RNR_DIRECT));
        }
        break;
    case 0xb409: case 0xb40e: case 0xb420:
        if (r[0x31c] && r[0xbff] == 2) id = r[0x29d];
        else if (rnr_roster_career(r) && planet < RNR_PLANETS) id = rnr_roster_rival(mods,r,RNR_HEROES + planet);
        else break;
        if (cpu->pc != 0xb409) install(mods,m,id,cpu->pc == 0xb40e ? 0x2200 : 0x2120);
        else if (id < rnr_roster_size(mods)) {
            cpu->a = (uint16_t)portrait(id);
            cpu->x = (uint16_t)palette(id);
        }
        break;
    case 0xaca5: case 0xacbc:
        if (extended(cpu->x)) {
            cpu->a = rnr_voice(m,cpu->x);
            cpu->pc += 3; /* replace LDA $AF28,X, keep the native STA */
        }
        break;
    case 0xabc2: /* TAY before the four vehicle bonus lookups */
        if (extended(cpu->a & 255)) cpu->a = (uint16_t)rnr_ability(cpu->a & 255);
        break;
    case 0xabeb: /* Replace the base additions after the stock lookup. */
        if (cpu->x < 4 && (cpu->p & (JS_P_M | JS_P_X)) == (JS_P_M | JS_P_X)) {
            unsigned car = cpu->x;
            const uint8_t *d = custom(mods,r[0x29c + car]);
            if (d) {
                static const unsigned stat[] = {0xee5,0xee9,0xeed,0xedb};
                unsigned i;
                for (i = 0; i < 4; ++i) {
                    unsigned p = stat[i] + car;
                    m->wram[p] = (uint8_t)(r[p] - RNR_BYTE(m->rom, 0xabed+7*i, RNR_DIRECT) + d[26+i]);
                }
                if (r[0xee5+car] > 48) m->wram[0xee5+car] = 48;
            }
        }
        break;
    case 0xbfea: /* passwords have only three hero bits */
        if (extended(cpu->a & 255)) cpu->a = (uint16_t)rnr_ability(cpu->a & 255);
        break;
    }
}

/* The race announcer's four voice bytes identify the actual finishers,
   even after a seat handoff. A solo race has no second human podium. */
void rnr_roster_podium(const RnrMods *mods, JSV10_2Machine *m) {
    const uint8_t *r = m->wram;
    unsigned car, id, pc = m->cpu.pc;
    if (!rnr_roster_career(r) || !m->rom || m->rom_size != JSV10_2_ROM_SIZE) return;
    if (pc == 0xdeaf) {
        /* The return address points two bytes past JSR. Only rewrite
           the five name calls, never ordinary messages. */
        unsigned s = m->cpu.s;
        if (s > 0x1ffd || m->cpu.y >= 1024) return;
        pc = r[s+1] + 256u*r[s+2] - 2u;
        if (pc != 0xfb6c && pc != 0xfbd6 && pc != 0xfc27 && pc != 0xfc69 && pc != 0xfca7) return;
    }
    switch (pc) {
    case 0xfb6c: case 0xfb7a: case 0xfba1: case 0xfb7e: case 0xfba5: car = 0; break;
    case 0xfbd6: case 0xfbe4: case 0xfc0b: case 0xfbe8: case 0xfc0f: car = 1; break;
    case 0xfc27: case 0xfc2f: case 0xfc56: case 0xfc33: case 0xfc5a: car = r[0xbff]; break;
    case 0xfc69: case 0xfc6f: case 0xfc94: case 0xfc73: case 0xfc98: car = r[0xbff] + 1u; break;
    case 0xfca7: case 0xfcad: case 0xfcd2: case 0xfcb1: case 0xfcd6: car = 3; break;
    default: return;
    }
    for (id = 0; id < rnr_roster_size(mods); ++id)
        if (rnr_voice(m,id) == r[0x20c+car]) break;
    if (id == rnr_roster_size(mods)) return;
    switch (m->cpu.pc) {
    case 0xdeaf: {
        const uint8_t *d = custom(mods,id);
        unsigned i, end = m->cpu.y;
        if (d && ((r[0xc2] + 256u*r[0xc3] + 18u) & 1023u) == end)
            for (i = 0; i < 15; ++i) m->wram[0xdb00 + ((end-16u+i)&1023u)] = (uint8_t)(d[i]-32);
        break;
    }
    case 0xfb7e: case 0xfbe8: case 0xfc33: case 0xfc73: case 0xfcb1:
        install(mods,m,id,0x2200); break;
    case 0xfba5: case 0xfc0f: case 0xfc5a: case 0xfc98: case 0xfcd6:
        if (r[0x13b8] < 3) install(mods,m,id,0x2100u + 32u*r[0x13b8]);
        break;
    case 0xfb6c: case 0xfbd6: case 0xfc27: case 0xfc69: case 0xfca7:
        m->cpu.a = (uint16_t)name_id(id); break;
    case 0xfb7a: case 0xfbe4: case 0xfc2f: case 0xfc6f: case 0xfcad:
        m->cpu.a = (uint16_t)portrait(id); break;
    default: m->cpu.a = (uint16_t)palette(id); break;
    }
}

/* The original Hall of Heroes sheet has only seven sprites. Load the
   winner's 64x64 portrait and its palette with the stock decompressors.
   A single portrait has eight tiles per row. The OBJ sheet has sixteen. */
void rnr_roster_trophy(const RnrMods *mods, JSV10_2Machine *m) {
    unsigned id = m->wram[0x26f];
    if (!extended(id)) return;
    switch (m->cpu.pc) {
    case 0xf756: m->cpu.a = (uint16_t)portrait(id); break;
    case 0xf760: {
#ifdef __EMSCRIPTEN__
        js_v10_2_ppu_flush_rows(&m->ppu);
#endif
        uint8_t *tiles = m->ppu.vram + 0x4000;
        unsigned row;
        const uint8_t *d = custom(mods,id);
        if (d) memcpy(tiles,d+30,2048);
        for (row = 7; row > 0; --row) {
            memcpy(tiles + 512*row, tiles + 256*row, 256);
            memset(m->ppu.vram_known + 0x4000 + 512*row, 1, 256);
        }
        m->cpu.a = (uint16_t)palette(id);
        break;
    }
    case 0xf764: install(mods,m,id,0x2100); break;
    case 0xf77e: m->cpu.y = 0; break; /* use the first sprite and palette */
    }
}
