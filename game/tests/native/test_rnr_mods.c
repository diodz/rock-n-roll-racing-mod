#include "rnr_mods.h"
#include "rnr_gameplay.h"
#include "rnr_roster.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define CHECK(cond) do { if (!(cond)) { fprintf(stderr, "Failed %s at line %d\n", #cond, __LINE__); return 1; } } while (0)

static JSV10_2Machine machine;
static uint8_t fake_rom[JSV10_2_ROM_SIZE];

static int test_asset_pack(void) {
    uint8_t bytes[12 + 13 + 12 + 32] = {
        'R','N','R','P','A','C','K','1', 2,0,0,0,
        4,0,0,0, 6,0,0,0, 1,0,0,0, 8, /* course 6 */
        1,0,0,0, 0x46,0,0,0, 32,0,0,0, 0xaa,0x55
    };
    uint8_t digest[32] = {0};
    RnrMods mods = {0};
    JSCPU *cpu = &machine.cpu;
    uint8_t *r = machine.wram;
    memset(&machine, 0, sizeof(machine));
    memset(fake_rom, 0, sizeof(fake_rom));
    machine.rom = fake_rom;
    machine.rom_size = sizeof(fake_rom);
    fake_rom[0x98000 + 4*0x46 + 1] = 4;
    fake_rom[0x98400] = 32;
    CHECK(!rnr_assets_load(&mods.assets, fake_rom, bytes, sizeof(bytes)-1, digest));
    CHECK(!mods.assets);
    CHECK(rnr_assets_load(&mods.assets, fake_rom, bytes, sizeof(bytes), digest));
    bytes[37] = 0; /* the pack owns its own copy */
    cpu->pbr = 0x80;
    cpu->pc = 0x85b5;
    cpu->s = 0x100;
    r[0x108] = 0x21; /* destination $2100 */
    r[0x10a] = 0x84;
    r[0x10b] = 0x93; /* source $93:8400 */
    r[0x38] = 31;
    r[0x39] = 0x21;
    r[0x3a] = 0x7e;
    machine.scheduler.nmi_pending = 1;
    rnr_mods_before_step(&mods, &machine);
    CHECK(!r[0x2100]);
    machine.scheduler.nmi_pending = 0;
    rnr_mods_before_step(&mods, &machine);
    CHECK(r[0x2100] == 0xaa && r[0x2101] == 0x55);
    cpu->pc = 0x8458;
    machine.ppu.vram_address = 0x2110;
    machine.ppu.vram_increment = 1;
    rnr_mods_before_step(&mods, &machine);
    CHECK(machine.ppu.vram[0x4200] == 0xaa && machine.ppu.vram[0x4201] == 0x55);
    CHECK(rnr_mods_set(&mods, 2, 100));
    cpu->p = JS_P_M | JS_P_X;
    cpu->pc = 0x80b3;
    r[0xbff] = 1;
    fake_rom[0x2ab] = 6;
    rnr_mods_before_step(&mods, &machine);
    CHECK(r[0x13bf] == 6);
    cpu->pc = 0x80b7;
    r[0x1f40] = 4;
    r[0x31c] = 1;
    rnr_mods_before_step(&mods, &machine);
    CHECK(r[0x1f40] == 4);
    r[0x31c] = 0;
    rnr_mods_before_step(&mods, &machine);
    CHECK(r[0x1f40] == 8);
    free(mods.assets);
    return 0;
}

/* Write a kind-6 row independently of either editor. Portrait tiles and
   palette are zeroed. The optional high-resolution pixels follow the BRR. */
static size_t driver_entry(uint8_t *entry, unsigned slot, uint8_t role, unsigned voice) {
    unsigned n = RNR_CUSTOM_HEADER + voice + ((role & 0x80u) ? 8192u : 0u);
    uint8_t *d = entry + 12;
    memset(entry, 0, 12u + n);
    entry[0] = 6;
    entry[4] = (uint8_t)(15u + slot);
    entry[8] = (uint8_t)n;
    entry[9] = (uint8_t)(n >> 8);
    memset(d, ' ', 25);
    d[0] = (uint8_t)('A' + slot);
    memcpy(d + 15, "EARTH", 5);
    d[25] = role;
    d[26] = 4;
    d[27] = 24;
    d[28] = 16;
    d[29] = 3;
    if (voice >= 9) d[RNR_CUSTOM_HEADER + voice - 9] = 1;
    if (role & 0x80u) memset(d + RNR_CUSTOM_HEADER + voice, 0x73, 8192);
    return 12u + n;
}

static int test_custom_drivers(void) {
    static uint8_t bytes[12 + 10 * (12 + RNR_CUSTOM_HEADER) + 4104 + 2 * 8192] = {
        'R','N','R','P','A','C','K','1', 1,0,0,0
    };
    const uint8_t digest[32] = {0};
    const unsigned bad[] = {0,15,25,25,25,26,27,28,29,2110,2119};
    const uint8_t invalid[] = {'?',0,9,0x30,0x40,5,25,17,4,1,3};
    uint8_t *d = bytes + 24;
    RnrMods mods = {0};
    size_t size, end;
    unsigned i;
    memset(fake_rom, 0, sizeof(fake_rom));
    size = 12 + driver_entry(bytes+12, 0, 1, 18);
    for (i = 0; i < sizeof(bad)/sizeof(*bad); ++i) {
        uint8_t previous = d[bad[i]];
        d[bad[i]] = invalid[i];
        CHECK(!rnr_assets_load(&mods.assets, fake_rom, bytes, size, digest));
        CHECK(!mods.assets);
        d[bad[i]] = previous;
    }
    d[2119] = 0; /* Missing END on the final block. */
    CHECK(!rnr_assets_load(&mods.assets, fake_rom, bytes, size, digest));
    d[2119] = 1;
    d[25] |= 0x80; /* HD flag without pixel data. */
    CHECK(!rnr_assets_load(&mods.assets, fake_rom, bytes, size, digest));
    d[25] = 1;
    CHECK(rnr_assets_load(&mods.assets, fake_rom, bytes, size, digest));
    CHECK(mods.assets->voice_size[0] == 18 && mods.assets->custom_count == 1);
    free(mods.assets);
    mods.assets = NULL;

    size = 12 + driver_entry(bytes+12, 0, 0x81, 4104);
    CHECK(!rnr_assets_load(&mods.assets, fake_rom, bytes, size, digest));
    size = 12 + driver_entry(bytes+12, 0, 0x81, 17);
    CHECK(!rnr_assets_load(&mods.assets, fake_rom, bytes, size, digest));
    size = 12 + driver_entry(bytes+12, 0, 0x81, 4095);
    CHECK(!rnr_assets_load(&mods.assets, fake_rom, bytes, size-1, digest));
    bytes[8] = 2;
    end = size + driver_entry(bytes+size, 1, 0x11, 0);
    /* Different abilities and portraits cannot share the same boss role. */
    CHECK(!rnr_assets_load(&mods.assets, fake_rom, bytes, end, digest));
    bytes[size+12+25] = 0;
    bytes[size+12] = 'A'; /* Duplicate name. */
    CHECK(!rnr_assets_load(&mods.assets, fake_rom, bytes, end, digest));
    bytes[size+12] = 'B';
    bytes[size+4] = 17; /* Skipped ID. */
    CHECK(!rnr_assets_load(&mods.assets, fake_rom, bytes, end, digest));
    bytes[size+4] = 16;
    for (i = 2; i < 6; ++i) end += driver_entry(bytes+end, i, 0, 0);
    end += driver_entry(bytes+end, 6, 0x12, 0);
    end += driver_entry(bytes+end, 7, 0x28, 0);
    bytes[8] = 8;
    CHECK(rnr_assets_load(&mods.assets, fake_rom, bytes, end, digest));
    CHECK(rnr_roster_size(&mods) == 23 && mods.assets->voice_size[0] == 4095);
    CHECK(mods.assets->voice_size[1] == 0 && mods.assets->custom[7][0] == 'H');
    /* The owned copy keeps the HD tail separate from the audio bytes. */
    d[2110+4095] = 0;
    CHECK(mods.assets->custom[0][2110+4095] == 0x73);
    CHECK(rnr_mods_set_profile(&mods, 3, 22, 1, 0));
    CHECK(!rnr_mods_set_profile(&mods, 3, 23, 1, 0));
    memset(&machine, 0, sizeof(machine));
    machine.rom = fake_rom;
    machine.rom_size = sizeof(fake_rom);
    uint8_t *r = machine.wram;
    JSCPU *cpu = &machine.cpu;
    cpu->pbr = 0x80;
    r[0xbff] = 1;
    r[0x299] = 1;
    r[0xe26] = r[0xe28] = 1;
    cpu->pc = 0x8a51;
    cpu->p = JS_P_M | JS_P_X;
    cpu->x = 1;
    rnr_mods_before_step(&mods, &machine);
    CHECK(r[0x20d] == 46);
    cpu->x = 3;
    rnr_mods_before_step(&mods, &machine);
    CHECK(r[0x20f] == 47);
    /* The existing pickup-removal hook ignores CPU cars and the matching
       power-up, but treats each of the four players identically. */
    cpu->pc = 0xe285;
    cpu->p = 0;
    cpu->a = 0x23fa;
    r[0x328] = 1;
    r[0xbd0] = 1;
    r[0x29d] = 21;
    r[0xee0] = 1;
    rnr_mods_before_step(&mods, &machine);
    CHECK(r[0xee0] == 1);
    r[0xbff] = 2;
    mods.driving = 4;
    for (i = 0; i < 4; ++i) {
        unsigned slot = i + 4 * (i % 2);
        r[0xbd0] = (uint8_t)i;
        r[0x29c+i] = 21;
        r[0xdfe + i] = (uint8_t)i;
        r[0xedf+i] = (uint8_t)(3 + 2*i);
        cpu->a = 0x23fe;
        rnr_mods_before_step(&mods, &machine);
        CHECK(r[0xedf+i] == 3 + 2*i);
        cpu->a = 0x23fa;
        rnr_mods_before_step(&mods, &machine);
        CHECK(r[0xedf+i] == 5 + 2*i);
        cpu->a = 0x23fc;
        rnr_mods_before_step(&mods, &machine);
        CHECK(r[0xedf+i] == 6 + 2*i);
        r[0x29c+i] = 22;
        r[0xe3b+i] = (uint8_t)(i % 2);
        r[0xe87+slot] = 2;
        rnr_mods_before_step(&mods, &machine);
        CHECK(!r[0xea9+slot]);
        cpu->a = 0x23fa;
        rnr_mods_before_step(&mods, &machine);
        CHECK(r[0xea9+slot] == 1);
        cpu->a = 0x23fe;
        rnr_mods_before_step(&mods, &machine);
        rnr_mods_before_step(&mods, &machine);
        CHECK(r[0xea9+slot] == 2);
    }
    free(mods.assets);
    mods.assets = NULL;

    /* Appending the ninth driver preserves earlier name IDs. A tenth
       entry must still fail even with a valid role, portrait and name. */
    size = end + driver_entry(bytes+end, 8, 0x80, 9);
    end = size + driver_entry(bytes+size, 9, 0, 0);
    bytes[8] = 10;
    CHECK(!rnr_assets_load(&mods.assets, fake_rom, bytes, end, digest));
    bytes[8] = 9;
    CHECK(rnr_assets_load(&mods.assets, fake_rom, bytes, size, digest));
    CHECK(rnr_roster_size(&mods) == 24 && mods.assets->custom[8][0] == 'I');
    CHECK(mods.assets->voice_size[8] == 9 && mods.assets->custom[8][RNR_CUSTOM_HEADER+9] == 0x73);
    CHECK(rnr_mods_set_profile(&mods, 3, 23, 1, 0));
    CHECK(!rnr_mods_set_profile(&mods, 3, 24, 1, 0));
    CHECK(rnr_voice(&machine,22) == 47 && rnr_voice(&machine,23) == 48);
    /* Legacy playback looks the command up once and resumes from the
       saved WRAM cursor, without reading the portrait after the BRR. */
    cpu->pc = 0xfbce;
    cpu->p = 0;
    cpu->y = 3*48;
    rnr_custom_voice(mods.assets,&machine);
    CHECK(cpu->pc == 0xfc05 && r[0x1aeb] == 0xe8 && cpu->a == 9);
    cpu->pc = 0xfc5b;
    cpu->p = JS_P_M | JS_P_X;
    r[0xdb] = r[0x1aeb];
    r[0xda] = 0x80;
    r[0xd9] = 0;
    rnr_custom_voice(mods.assets,&machine);
    CHECK(cpu->a == 1);
    r[0xd9] = 9;
    rnr_custom_voice(mods.assets,&machine);
    CHECK(cpu->a == 0);
    free(mods.assets);
    return 0;
}

static int test_gameplay(void) {
    uint8_t bytes[24 + RNR_GAMEPLAY_SIZE] = {
        'R','N','R','P','A','C','K','1', 1,0,0,0,
        5,0,0,0, 1,0,0,0, RNR_GAMEPLAY_SIZE,0,0,0
    };
    const uint8_t digest[32] = {0};
    const uint8_t stats[] = {48, 192, 184, 5, 48};
    uint8_t *g = bytes + 24, *r = machine.wram;
    JSCPU *cpu = &machine.cpu;
    RnrMods mods = {0};
    unsigned i;
    memset(&machine, 0, sizeof(machine));
    memset(fake_rom, 0, sizeof(fake_rom));
    machine.rom = fake_rom;
    machine.rom_size = sizeof(fake_rom);
    fake_rom[0x929c] = 3;
    for (i = 0; i < 30; ++i) g[i] = (uint8_t)(i + 1);
    g[0] = 189;
    g[2] = 82;
    g[3] = 96;
    g[4] = 11;
    g[7] = 250;
    g[8] = 112;
    for (i = 0; i < 5; ++i) memcpy(g + 30 + i*5, stats, sizeof(stats));
    g[55 + RNR_SHRED*4] = 4;
    g[55 + RNR_SHRED*4 + 1] = 24;
    memset(g + 115, 17, 12);
    g[127] = 3;
    g[131] = 6;
    g[148] = 1;
    g[149] = 5;
    g[150] = 11;
    g[151] = 10;
    CHECK(!rnr_assets_load(&mods.assets, fake_rom, bytes, sizeof(bytes), digest));
    CHECK(!mods.assets && !fake_rom[0x966f8] && !fake_rom[0x92b0]);
    g[151] = 12;
    g[0] = 9;
    CHECK(!rnr_gameplay_valid(g)); /* only the two later models are affordable */
    g[0] = 10;
    CHECK(rnr_gameplay_valid(g)); /* Air Blade is the only affordable starter */
    g[0] = 189;
    CHECK(rnr_assets_load(&mods.assets, fake_rom, bytes, sizeof(bytes), digest));
    memset(g, 0, RNR_GAMEPLAY_SIZE);
    CHECK(mods.assets->gameplay[0] == 189 && fake_rom[0x966f8] == 48);
    CHECK(fake_rom[0x92af] == 0x20 && fake_rom[0x92b0] == 0x11);
    CHECK(fake_rom[0x9ba3] == 0x70 && fake_rom[0x9baf] == 0x40); /* armor and tires */
    CHECK(fake_rom[0x9bdb] == 0x30 && fake_rom[0x9be0] == 0x03); /* claw and jets */
    CHECK(fake_rom[0x96714] == 6 && fake_rom[0x213a] == 1 && fake_rom[0xaf17] == 17);
    CHECK(fake_rom[0xfed4] == 8 && fake_rom[0xfed7] == 0x20);
    cpu->pbr = 0x81;
    cpu->pc = 0xac96;
    cpu->p = JS_P_M | JS_P_X;
    r[0xbff] = 1;
    rnr_mods_before_step(&mods, &machine);
    CHECK(!r[0xe08]); /* not a new game */
    r[0x31b] = 1;
    rnr_mods_before_step(&mods, &machine);
    CHECK(r[0xe07] == 0x90 && r[0xe08] == 0x18 && r[0xe0c] == 0x18);
    cpu->pc = 0xf9c1;
    r[0xc39] = 3;
    r[0xe1c] = 1;
    rnr_mods_before_step(&mods, &machine);
    CHECK(r[0xe08] == 0x18); /* quit */
    r[0xe1c] = 0;
    machine.scheduler.nmi_pending = 1;
    rnr_mods_before_step(&mods, &machine);
    CHECK(r[0xe08] == 0x18);
    machine.scheduler.nmi_pending = 0;
    rnr_mods_before_step(&mods, &machine);
    CHECK(!r[0xe07] && r[0xe08] == 0x20 && !r[0x2a8]);
    cpu->pc = 0xabeb;
    r[0x29c] = RNR_SHRED;
    r[0xee5] = 47;
    r[0xee9] = 192;
    fake_rom[0xabf4 + rnr_ability(RNR_SHRED)] = 16;
    rnr_mods_before_step(&mods, &machine);
    CHECK(r[0xee5] == 48 && r[0xee9] == 200);
    cpu->pbr = 0x92;
    cpu->pc = 0xe61f;
    cpu->a = 0x4400;
    r[0x31c] = 1;
    rnr_mods_before_step(&mods, &machine);
    CHECK(cpu->a == 0x4400);
    r[0x31c] = 0;
    rnr_mods_before_step(&mods, &machine);
    CHECK(cpu->a == 0x4402 && !r[0x336]);
    cpu->pbr = 0x81;
    cpu->p = 0;
    cpu->pc = 0xfabf;
    rnr_mods_before_step(&mods, &machine);
    CHECK(cpu->a == 8);
    cpu->pc = 0xfaf3;
    rnr_mods_before_step(&mods, &machine);
    CHECK(cpu->a == 9);
    cpu->pbr = 0x80;
    cpu->pc = 0xe086;
    cpu->p = JS_P_M | JS_P_X;
    for (i = 0; i < 4; ++i) {
        cpu->x = (uint16_t)i;
        r[0xdfe + i] = (uint8_t)(3-i);
        cpu->a = (uint16_t)(0xab00 + 6 + 2*(3-i));
        rnr_mods_before_step(&mods, &machine);
        CHECK(cpu->a == (0xab00u | fake_rom[0x213a + 3-i]));
    }
    r[0xdfe + 3] = 4; /* invalid level */
    cpu->a = 14;
    rnr_mods_before_step(&mods, &machine);
    CHECK(cpu->a == 14);
    free(mods.assets);
    return 0;
}

static int test_roster(void) {
    static const uint8_t voices[] = {17,15,14,16,22,27,13,24,23,21,18,19,20,25,26};
    static const uint8_t skills[] = {0,1,2,3,4,5,1,4};
    static const uint16_t sound_branches[] = {0xf973,0xf9ba,0xfb88};
    RnrMods mods = {0};
    JSCPU *cpu = &machine.cpu;
    uint8_t *r = machine.wram;
    unsigned i;
    memset(&machine, 0, sizeof(machine));
    machine.rom = fake_rom;
    machine.rom_size = sizeof(fake_rom);
    memcpy(fake_rom+0xaf28, voices, 7);
    memcpy(fake_rom+0x4356, voices+7, 6);
    r[0xbff] = 2;
    cpu->pbr = 0x81;
    for (i = 7; i < 15; ++i) {
        CHECK(rnr_mods_set_profile(&mods, 2, (int)i, 1, 0));
        cpu->p = JS_P_M | JS_P_X;
        cpu->x = (uint16_t)i;
        cpu->pc = 0xaca5;
        rnr_mods_before_step(&mods, &machine);
        CHECK(cpu->a == voices[i] && cpu->pc == 0xaca8);
        cpu->a = (uint16_t)(0xbc00 + i);
        cpu->pc = 0xabc2;
        rnr_mods_before_step(&mods, &machine);
        CHECK(cpu->a == skills[i-7]);
        r[0x20c] = voices[i];
        cpu->p = 0;
        cpu->pc = 0xfb7a;
        rnr_mods_before_step(&mods, &machine);
        CHECK(cpu->a == (i == 14 ? 0x53 : 0x46 + i));
        cpu->pc = 0xfba1;
        rnr_mods_before_step(&mods, &machine);
        CHECK(cpu->a == 0x4d + i);
    }
    /* P2 chose Snake. On every planet the displaced boss is Cyberhawk.
       The same lineup must apply while another player borrows P2's slot. */
    CHECK(rnr_mods_set_drivers(&mods, 3, 0, 0));
    mods.menus.count = 3;
    mods.menus.bank[0][0] = 0;
    mods.menus.bank[1][0] = 14;
    r[0xe28] = 1;
    for (i = 0; i < 6; ++i) {
        r[0x299] = (uint8_t)i;
        r[0x29c] = (uint8_t)(7+i);
        r[0x29d] = 14;
        mods.menus.turn = 2;
        cpu->pbr = 0x81;
        cpu->p = 0;
        cpu->pc = 0xb409;
        rnr_mods_before_step(&mods, &machine);
        CHECK(cpu->a == 0x40 && cpu->x == 0x47);
        r[0x29d] = 0;
        mods.menus.turn = 0;
        cpu->pbr = 0x80;
        cpu->p = JS_P_M | JS_P_X;
        cpu->x = 3;
        cpu->pc = 0x8a51;
        rnr_mods_before_step(&mods, &machine);
        CHECK(r[0x20f] == voices[1]);
        cpu->y = (uint16_t)(i*8 + 1);
        cpu->pc = 0x8a82;
        rnr_mods_before_step(&mods, &machine);
        CHECK(cpu->y == i*8);
        r[0x29c] = 2;
        cpu->pc = 0x8a51;
        rnr_mods_before_step(&mods, &machine);
        CHECK(r[0x20f] == voices[7+i]);
    }
    /* A muted viewport and a genuine CPU must retain the two-port filter. */
    r[0x328] = 1;
    mods.driving = 3;
    for (i = 0; i < sizeof(sound_branches)/sizeof(*sound_branches); ++i) {
        cpu->pc = sound_branches[i];
        cpu->p |= JS_P_C;
        cpu->x = 3;
        rnr_mods_before_step(&mods, &machine);
        CHECK(cpu->p & JS_P_C);
        cpu->x = 2;
        r[0x32e] = 1;
        rnr_mods_before_step(&mods, &machine);
        CHECK(cpu->p & JS_P_C);
        r[0x32e] = 0;
        rnr_mods_before_step(&mods, &machine);
        CHECK(!(cpu->p & JS_P_C));
    }
    return 0;
}

/* A VBlank between publishing the queue and returning to the menu
   used to consume the first 77 bytes and leave a dangling terminator. */
static int test_hero_card(void) {
    RnrMods mods = {0};
    JSCPU *cpu = &machine.cpu;
    uint8_t *r = machine.wram, *q = r + 0xdb00;
    memset(&machine, 0, sizeof(machine));
    machine.rom = fake_rom;
    machine.rom_size = sizeof(fake_rom);
    fake_rom[0xdfb6 + 2*0x7a + 1] = 0x90;
    memcpy(fake_rom+0x9000, "RIP", 4);
    cpu->pbr = 0x81;
    cpu->pc = 0xdeaf;
    cpu->s = 0x1f0;
    cpu->y = 67;
    r[0x2b0] = RNR_RIP;
    r[0xc2] = 0xf6;
    r[0xc3] = 3; /* queue wraps through 1023 */
    q[6] = q[17] = 13;
    q[66] = 0xdf;
    rnr_mods_before_step(&mods, &machine);
    CHECK(cpu->y == 67 && !q[1016]); /* another text caller */
    r[cpu->s+1] = 0x49;
    r[cpu->s+2] = 0xa8;
    machine.scheduler.nmi_pending = 1;
    rnr_mods_before_step(&mods, &machine);
    CHECK(cpu->y == 67 && !q[1016]);
    machine.scheduler.nmi_pending = 0;
    rnr_mods_before_step(&mods, &machine);
    CHECK(cpu->y == 68 && q[67] == 0xdf && q[7] == 13);
    CHECK(q[1016] == 'R'-32 && q[1018] == 'P'-32 && q[9] == 'R'-32);
    CHECK(r[0xc2] == 0xf6 && r[0xc3] == 3); /* STY publishes it next */
    return 0;
}

static void put_bonus_row(unsigned row, const char *text) {
    uint8_t *v = machine.ppu.vram + 0xbcd6 + 64*row;
    for (unsigned i = 0; i < 15; ++i) {
        v[2*i] = *text ? (uint8_t)(*text++ - 32) : 0;
        v[2*i+1] = 0x30;
    }
}

/* Read the glyph IDs back from actual rendered dots. Use a test font that
   draws each tile index as a binary number in its first scanline. */
static int check_bonus_row(unsigned row, const char *expected) {
    JSV10_2Ppu *p = &machine.ppu;
    unsigned y = 152 + 8*row;
    const uint8_t *pixels = p->framebuffer + 512*y + 2*88;
    uint8_t raw[3*64];
    memcpy(raw, p->vram + 0xbcd6, sizeof(raw));
    for (unsigned brightness = 15; brightness >= 8; brightness -= 7) {
        p->registers[0] = (uint8_t)brightness;
        CHECK(js_v10_2_ppu_render_scanline(p,y+1,y));
        for (unsigned i = 0; i < 15; ++i) {
            unsigned tile = 0;
            for (unsigned j = 0; j < 8; ++j)
                tile = tile*2 + (pixels[16*i+2*j] != 0);
            CHECK(tile == (i < strlen(expected) ? (unsigned)(expected[i]-32) : 0));
        }
        CHECK(!memcmp(raw,p->vram + 0xbcd6,sizeof(raw)));
    }
    return 0;
}

static int test_hero_display(void) {
    JSV10_2Ppu *p = &machine.ppu;
    memset(&machine,0,sizeof(machine));
    p->registers[5] = 9;
    p->registers[9] = 0x5d;
    p->registers[12] = 5;
    p->registers[0x2c] = 4;
    p->bg_scroll[5] = 1023;
    p->cgram[17] = 31;
    for (unsigned i = 0; i < 64; ++i) p->vram[0xa000 + 16*i] = (uint8_t)i;
    put_bonus_row(0,"+4 SPD  +3 TURN");
    put_bonus_row(1,"+16 ACCEL");
    put_bonus_row(2,"+8 JUMPING");
    CHECK(!check_bonus_row(0,"+4 SPD  +3 TURN"));
    CHECK(!check_bonus_row(1,"+1 ACCELERATION"));
    CHECK(!check_bonus_row(2,"+1 JUMPING"));
    put_bonus_row(1,"+24 ACCEL");
    put_bonus_row(2,"+16 JUMPING");
    CHECK(!check_bonus_row(1,"+1.5 ACCEL"));
    CHECK(!check_bonus_row(2,"+2 JUMPING"));
    put_bonus_row(0,"+1 ACCEL");
    put_bonus_row(1,"+9 JUMPING");
    CHECK(!check_bonus_row(0,"+0.0625 ACCEL"));
    CHECK(!check_bonus_row(1,"+1.125 JUMPING"));
    put_bonus_row(0,"+1 JUMPING");
    CHECK(!check_bonus_row(0,"+0.125 JUMPING"));
    /* Stock cards are already in points. */
    put_bonus_row(0,"");
    put_bonus_row(1,"+1 ACCELERATION");
    put_bonus_row(2,"+1 JUMPING");
    CHECK(!check_bonus_row(1,"+1 ACCELERATION"));
    CHECK(!check_bonus_row(2,"+1 JUMPING"));
    return 0;
}

static int test_menu_turns(void) {
    RnrMods mods = {0};
    JSCPU *cpu = &machine.cpu;
    uint8_t *r = machine.wram;
    memset(&machine, 0, sizeof(machine));
    CHECK(sizeof(mods.menus) == 82); /* browser save contract */
    CHECK(rnr_mods_set_drivers(&mods, 4, 0, 0));
    cpu->pbr = 0x81;
    cpu->p = JS_P_M | JS_P_X;
    cpu->pc = 0xacc2;
    r[0xbff] = 2;
    r[0x33c] = 1;
    r[0x29d] = 1;
    r[0x2a1] = 8;
    r[0xe0c] = 2;
    rnr_mods_before_step(&mods, &machine);
    CHECK(cpu->pc == 0xacc2); /* unmodified replay */
    mods.menus.count = 4;
    mods.menus.phase = 1;
    machine.scheduler.nmi_pending = 1;
    rnr_mods_before_step(&mods, &machine);
    CHECK(!mods.menus.turn);
    machine.scheduler.nmi_pending = 0;
    rnr_mods_before_step(&mods, &machine);
    CHECK(mods.menus.turn == 2 && cpu->pc == 0xacb3);
    cpu->pc = 0xa5ec;
    rnr_mods_before_step(&mods, &machine);
    CHECK(cpu->a == 2);
    r[0x29d] = 2;
    cpu->pc = 0xacc2;
    rnr_mods_before_step(&mods, &machine);
    CHECK(mods.menus.turn == 3 && cpu->pc == 0xacb3);
    cpu->pc = 0xa902;
    rnr_mods_before_step(&mods, &machine);
    CHECK(cpu->p & JS_P_Z); /* skip P3's hero */
    r[0x29d] = 4;
    cpu->pc = 0xacc2;
    rnr_mods_before_step(&mods, &machine);
    CHECK(!mods.menus.turn && mods.menus.phase == 2 && r[0x29d] == 1);
    r[0x2a1] = 3;
    r[0xe0c] = 0;
    r[0xe0b] = 0x20;
    r[0x2a2] = 5;
    cpu->pc = 0xace1;
    rnr_mods_before_step(&mods, &machine);
    CHECK(cpu->pc == 0xacd7 && r[0x29d] == 2 && r[0x2a3] == 3);
    CHECK(r[0xe0c] == 2 && r[0xe0b] == 0 && r[0x2a1] == 8);
    cpu->pc = 0xace1;
    rnr_mods_before_step(&mods, &machine);
    CHECK(r[0x29d] == 4 && r[0x2a3] == 2);
    cpu->pc = 0xace1;
    rnr_mods_before_step(&mods, &machine);
    CHECK(!mods.menus.turn && r[0x29d] == 1 && r[0x2a1] == 3);
    CHECK(r[0xe0c] == 0 && r[0xe0b] == 0x20);
    return 0;
}

#if defined(_WIN32) && !defined(RNR_LIBRARY)
static int test_desktop_schedule(void) {
    for (unsigned players = 1; players <= 2; ++players) {
        RnrMods mods = {0};
        uint8_t *r = machine.wram;
        memset(&machine,0,sizeof machine);
        machine.rom = fake_rom;
        machine.rom_size = sizeof fake_rom;
        fake_rom[0x29e] = 8;
        machine.cpu.p = JS_P_M | JS_P_X;
        machine.cpu.pbr = 0x81;
        r[0xbff] = (uint8_t)players;
        r[0x31b] = r[0x29a] = 1;
        machine.cpu.pc = 0xc985;
        rnr_mods_before_step(&mods,&machine);
        CHECK(r[0x29a] == 1); /* legacy snapshot */
        machine.cpu.pc = 0xac96;
        rnr_mods_before_step(&mods,&machine);
        CHECK(!r[0x29a]);
        machine.cpu.pbr = 0x80;
        for (unsigned i = 0; i < 8; ++i) {
            r[0x29b] = (uint8_t)i;
            machine.cpu.pc = 0x80a2;
            rnr_mods_before_step(&mods,&machine);
            CHECK(r[0x29a] == (i < 4));
            machine.cpu.pc = 0x80c4;
            rnr_mods_before_step(&mods,&machine);
            CHECK(!r[0x29a]);
        }
        machine.cpu.pbr = 0x81;
        machine.cpu.pc = 0xc985;
        r[0x299] = r[0x29a] = 1;
        rnr_mods_before_step(&mods,&machine);
        CHECK(!r[0x29a] && r[0x299] == 1);
        r[0x31c] = r[0x29a] = 1;
        rnr_mods_before_step(&mods,&machine);
        CHECK(r[0x29a] == 1);
    }
    return 0;
}
#endif

static int test_qualification(void) {
    static const uint16_t branches[] = {0xc690, 0xc6f5, 0xc8d2, 0xc99f, 0xc9a7, 0xc94d, 0xc95d};
    RnrMods mods = {0};
    JSCPU *cpu = &machine.cpu;
    uint8_t *r = machine.wram;
    unsigned i, winner;
    uint8_t initial = JS_P_M | JS_P_X | JS_P_N;
    memset(&machine, 0, sizeof(machine));
    CHECK(!rnr_mods_set_points(NULL, 1, 2));
    CHECK(rnr_mods_set_points(&mods, 0, 56));
    CHECK(!rnr_mods_set_points(&mods, -1, 1));
    CHECK(!rnr_mods_set_points(&mods, 1, -1));
    CHECK(!rnr_mods_set_points(&mods, 57, 1));
    CHECK(!rnr_mods_set_points(&mods, 1, 57));
    CHECK(!mods.points[0] && mods.points[1] == 56);
    cpu->pbr = 0x81;
    r[0xbff] = 2;
    r[0x2ab] = 10;
    CHECK(rnr_mods_set_drivers(&mods, 4, 0, 0));
    for (winner = 0; winner <= 4; ++winner) {
        r[0x2a8] = (uint8_t)(winner == 0 ? 10 : 1);
        r[0x2a9] = (uint8_t)(winner == 1 ? 10 : 2);
        CHECK(rnr_mods_set_points(&mods, winner == 2 ? 10 : 8, winner == 3 ? 10 : 9));
        for (i = 0; i < sizeof(branches) / sizeof(*branches); ++i) {
            cpu->p = initial;
            cpu->pc = branches[i];
            rnr_mods_before_step(&mods, &machine);
            CHECK(cpu->p == (initial | (winner < 4 ? JS_P_C : 0)));
            CHECK(r[0x2a8] == (winner == 0 ? 10 : 1));
            CHECK(r[0x2a9] == (winner == 1 ? 10 : 2));
        }
    }
    CHECK(rnr_mods_set_points(&mods, 9, 10));
    CHECK(rnr_mods_set_drivers(&mods, 3, 0, 0));
    rnr_mods_before_step(&mods, &machine);
    CHECK(cpu->p == initial); /* P4 inactive */
    CHECK(rnr_mods_set_points(&mods, 10, 9));
    r[0x31c] = 1;
    rnr_mods_before_step(&mods, &machine);
    CHECK(cpu->p == initial);
    r[0x31c] = 0;
    rnr_mods_before_step(&mods, &machine);
    CHECK(cpu->p == (initial | JS_P_C));
    cpu->p = initial;
    CHECK(rnr_mods_set_drivers(&mods, 2, 0, 0));
    rnr_mods_before_step(&mods, &machine);
    CHECK(cpu->p == initial);
    cpu->pc = 0xc913;
    rnr_mods_before_step(&mods, &machine);
    CHECK(mods.division_resets == 1 && !mods.points[0] && !mods.points[1]);
    CHECK(rnr_mods_set_points(&mods, 56, 42));
    cpu->pc = 0xc96b;
    machine.scheduler.nmi_pending = 1;
    rnr_mods_before_step(&mods, &machine);
    CHECK(mods.division_resets == 1 && mods.points[0] == 56 && mods.points[1] == 42);
    machine.scheduler.nmi_pending = 0;
    rnr_mods_before_step(&mods, &machine);
    CHECK(mods.division_resets == 2 && !mods.points[0] && !mods.points[1]);
    cpu->pc = 0xcf6d;
    rnr_mods_before_step(&mods, &machine);
    CHECK(cpu->pc == 0xcf69);
    cpu->pc = 0xcf6d;
    CHECK(rnr_mods_set_drivers(&mods, 3, 0, 0));
    rnr_mods_before_step(&mods, &machine);
    CHECK(cpu->pc == 0xcf69);
    cpu->pc = 0xd899;
    r[0x26f] = 4;
    r[0x356] = 6;
    rnr_mods_before_step(&mods, &machine);
    CHECK(cpu->pc == 0xd8a3 && !r[0x356]);
    cpu->pbr = 0x9f;
    cpu->p = JS_P_Z;
    cpu->pc = 0xf593;
    rnr_mods_before_step(&mods, &machine);
    CHECK(cpu->pc == 0xf593); /* not the final planet */
    r[0x299] = 6;
    CHECK(rnr_mods_set_drivers(&mods, 2, 0, 0));
    rnr_mods_before_step(&mods, &machine);
    CHECK(cpu->pc == 0xf610);
    cpu->pc = 0xf593;
    CHECK(rnr_mods_set_drivers(&mods, 4, 0, 0));
    rnr_mods_before_step(&mods, &machine);
    CHECK(cpu->pc == 0xf610);
    cpu->pc = 0xf619;
    rnr_mods_before_step(&mods, &machine);
    CHECK(cpu->pc == 0xf61e && cpu->a == 0xa8);
    cpu->pc = 0xfd35;
    rnr_mods_before_step(&mods, &machine);
    CHECK(cpu->a == 15);
    cpu->pc = 0xfd38;
    cpu->x = 0xfe02;
    cpu->y = 0xff07;
    rnr_mods_before_step(&mods, &machine);
    rnr_mods_before_step(&mods, &machine);
    CHECK(cpu->pc == 0xf5b2 && mods.trophy_requests == 1);
    CHECK(cpu->p == (JS_P_Z | JS_P_M | JS_P_X) && cpu->x == 2 && cpu->y == 7);
    return 0;
}

static int test_profiles(void) {
    RnrMods mods = {0};
    JSCPU *cpu = &machine.cpu;
    uint8_t *r = machine.wram;
    unsigned i;
    memset(&machine, 0, sizeof(machine));
    machine.rom = fake_rom;
    machine.rom_size = sizeof(fake_rom);
    cpu->p = JS_P_M | JS_P_X;
    cpu->pbr = 0x81;
    cpu->pc = 0xac96;
    r[0xbff] = 2;
    rnr_mods_before_step(&mods, &machine); /* password */
    CHECK(!mods.career_requests);
    r[0x31b] = 1;
    rnr_mods_before_step(&mods, &machine);
    CHECK(mods.career_requests == 1);
    cpu->pbr = 0x80;
    cpu->pc = 0x80a2;
    r[0x31c] = 1;
    rnr_mods_before_step(&mods, &machine);
    CHECK(!mods.race_requests);
    r[0x31c] = 0;
    rnr_mods_before_step(&mods, &machine);
    CHECK(mods.race_requests == 1);

    CHECK(!rnr_mods_set_profile(NULL, 2, 0, 0, 0));
    CHECK(!rnr_mods_set_profile(&mods, 1, 0, 0, 0));
    CHECK(!rnr_mods_set_profile(&mods, 4, 0, 0, 0));
    CHECK(rnr_mods_set_profile(&mods, 2, 6, 2, 0x1b6ffu));
    CHECK(!rnr_mods_set_profile(&mods, 2, 15, 1, 0));
    CHECK(!rnr_mods_set_profile(&mods, 2, -1, 1, 0));
    CHECK(!rnr_mods_set_profile(&mods, 2, 0, 5, 0));
    CHECK(!rnr_mods_set_profile(&mods, 2, 0, -2, 0));
    CHECK(!rnr_mods_set_profile(&mods, 2, 0, 1, 0x20000u));
    for (i = 8; i <= 14; i += 3)
        CHECK(!rnr_mods_set_profile(&mods, 2, 0, 1, 7u << i));
    CHECK(rnr_mods_set_profile(&mods, 3, 4, 0, 0));
    CHECK(rnr_mods_set_profile(&mods, 3, 0, -1, 0));
    CHECK(!mods.profile[1].enabled);
    CHECK(rnr_mods_set_drivers(&mods, 4, 0, 0));
    fake_rom[0x216c] = 8;
    fake_rom[0x216d] = 7;
    fake_rom[0xaf2e] = 13;
    fake_rom[0xaf2c] = 22;
    fake_rom[0x21b3] = 1;
    fake_rom[0x21b8] = 2;
    fake_rom[0x21bd] = 1;
    fake_rom[0x21b1] = 3;
    fake_rom[0x21b6] = 5;
    fake_rom[0x21bb] = 0;
    cpu->pc = 0x8a51;
    cpu->x = 2;
    r[0xe31] = 4;
    r[0xe27] = r[0xe28] = 1;
    r[0x255] = 1;
    rnr_mods_before_step(&mods, &machine);
    CHECK(r[0xe31] == 4 && !r[0xe32] && !(cpu->p & JS_P_Z));
    r[0x255] = 0;
    rnr_mods_before_step(&mods, &machine);
    CHECK(r[0xe31] == 5 && r[0xe32] == 1 && (cpu->p & JS_P_Z));
    CHECK(r[0x29e] == 6 && r[0x20e] == 13 && r[0x2a4] == 8 && r[0xdf4] == 2);
    CHECK(r[0xdf8] == 3 && r[0xdfc] == 3 && r[0xe00] == 3 && r[0xe04] == 3);
    CHECK(r[0xe35] == 1 && r[0xe39] == 2 && r[0xe3d] == 1);
    CHECK(r[0xe75] == 7 && r[0xe79] == 14 && r[0xe8d] == 7);
    cpu->p = JS_P_M | JS_P_X;
    cpu->x = 3;
    rnr_mods_before_step(&mods, &machine);
    CHECK(r[0xe31] == 5 && r[0xe32] == 1 && !(cpu->p & JS_P_Z));
    CHECK(rnr_mods_set_profile(&mods, 3, 4, 0, 0x0d39u));
    rnr_mods_before_step(&mods, &machine);
    CHECK(r[0xe31] == 6 && r[0xe32] == 2 && (cpu->p & JS_P_Z));
    CHECK(r[0x29f] == 4 && r[0x20f] == 22 && r[0x2a5] == 7 && r[0xdf5] == 0);
    CHECK(r[0xdf9] == 1 && r[0xdfd] == 2 && r[0xe01] == 3 && !r[0xe05]);
    CHECK(r[0xe7e] == 6 && r[0xe86] == 2 && r[0xe8a] == 1);
    CHECK(r[0xe27] == 1 && r[0xe28] == 1);

    cpu->pc = 0xaf4c;
    r[0x328] = 1;
    rnr_mods_before_step(&mods, &machine);
    cpu->pc = 0xdfc7;
    cpu->a = 0xff02;
    machine.scheduler.nmi_pending = 1;
    rnr_mods_before_step(&mods, &machine);
    CHECK(!mods.bonus[0] && !mods.bonus[1]);
    machine.scheduler.nmi_pending = 0;
    rnr_mods_before_step(&mods, &machine);
    CHECK(mods.bonus[0] == 1000 && !mods.bonus[1]);
    cpu->pc = 0xb695;
    cpu->x = 3;
    r[0xc44] = 15;
    rnr_mods_before_step(&mods, &machine);
    CHECK(!mods.bonus[1]);
    r[0xc44] = 16;
    rnr_mods_before_step(&mods, &machine);
    rnr_mods_before_step(&mods, &machine);
    CHECK(mods.bonus[1] == 5000 && r[0xef8] == 1);
    cpu->pbr = 0x81;
    cpu->pc = 0x80ca;
    cpu->p = JS_P_M;
    cpu->a = 3;
    rnr_mods_before_step(&mods, &machine);
    CHECK(mods.bonus[1] == 6000);
    r[0x328] = 3;
    rnr_mods_before_step(&mods, &machine);
    CHECK(mods.bonus[1] == 6000);
    /* A profile change after the race must not swap the podium driver. */
    CHECK(rnr_mods_set_profile(&mods, 2, 1, 0, 0));
    cpu->p = 0;
    cpu->pc = 0xfc27;
    rnr_mods_before_step(&mods, &machine);
    CHECK(cpu->a == 0x82);
    cpu->pc = 0xfc6f;
    rnr_mods_before_step(&mods, &machine);
    CHECK(cpu->a == 0x43);
    cpu->pc = 0xfc94;
    rnr_mods_before_step(&mods, &machine);
    CHECK(cpu->a == 0x4a);
    cpu->pc = 0xd883;
    cpu->p = JS_P_M | JS_P_X;
    cpu->y = 1;
    r[0x2a8] = 23;
    r[0x2a9] = 28;
    CHECK(rnr_mods_set_points(&mods, 28, 28));
    rnr_mods_before_step(&mods, &machine);
    CHECK(cpu->y == 1);
    CHECK(rnr_mods_set_points(&mods, 29, 29));
    rnr_mods_before_step(&mods, &machine);
    CHECK(cpu->y == 6);
    CHECK(rnr_mods_set_points(&mods, 29, 30));
    rnr_mods_before_step(&mods, &machine);
    CHECK(cpu->y == 4);
    r[0x20f] = 25; /* CPU voice, never substitute a stale human hero. */
    rnr_mods_before_step(&mods, &machine);
    CHECK(cpu->y == 6);
    return 0;
}

static int test_jet_shortcuts(void) {
    RnrMods mods = {0};
    JSCPU *cpu = &machine.cpu;
    uint8_t *r = machine.wram;
    memset(&machine, 0, sizeof(machine));
    cpu->pbr = 0x80;
    cpu->p = JS_P_M | JS_P_X;
    r[0xbff] = r[0x328] = 1;
    r[0xbe1] = r[0xef1] = 4;
    r[0xedf] = 6;
    r[0xdf2] = 2;
    r[0xead] = 1;
    for (unsigned i = 0; i < 15; ++i) r[0xdb5 + i] = (uint8_t)(20 + i);
    cpu->pc = 0x9917;
    rnr_mods_before_step(&mods, &machine);
    CHECK(!mods.jet_active);
    CHECK(rnr_mods_set_race(&mods, 0, 100, 6));
    CHECK(!rnr_mods_set_race(&mods, 1, 110, 7));
    CHECK(!rnr_mods_set_race(&mods, 1, 110, 1));
    CHECK(!rnr_mods_set_race(&mods, 1, 110, -1));
    CHECK(!rnr_mods_set_race(&mods, 1, 101, 3));
    CHECK(mods.jet_skips == 6 && !mods.circuit && !mods.speed_percent);
    machine.scheduler.nmi_pending = 1;
    rnr_mods_before_step(&mods, &machine);
    CHECK(!mods.jet_active);
    machine.scheduler.nmi_pending = 0;
    r[0xbc2] = 1;
    r[0xb9f] = 26;
    cpu->pc = 0xb767;
    rnr_mods_before_step(&mods, &machine); /* Ramp, no charge spent. */
    CHECK(!r[0xc55] && !r[0xc41]);
    for (unsigned model = 0; model < 5; ++model) {
        r[0xdf2] = (uint8_t)model;
        cpu->pc = 0x9917;
        rnr_mods_before_step(&mods, &machine);
        CHECK(mods.jet_active == (model == 2 || model == 3));
        cpu->pc = 0x92bd;
        r[0xbc2] = 0;
        rnr_mods_before_step(&mods, &machine);
        CHECK(!mods.jet_active);
    }
    r[0xdf2] = 3;
    cpu->pc = 0x9917;
    rnr_mods_before_step(&mods, &machine);
    CHECK(mods.jet_active == 1);
    r[0xc7e] = 1; /* Landing tick still counts. */
    cpu->pc = 0xb767;
    r[0xb9f] = 27;
    rnr_mods_before_step(&mods, &machine);
    CHECK(!r[0xc55] && !r[0xc41]);
    r[0xb9f] = 26;
    r[0xdb9] = 255; /* No search beyond a shorter course's terminator. */
    rnr_mods_before_step(&mods, &machine);
    CHECK(!r[0xc55] && !r[0xc41]);
    r[0xdb9] = 24;
    rnr_mods_before_step(&mods, &machine);
    CHECK(r[0xc55] == 6 && r[0xc41] == 6 && !mods.jet_active);
    r[0xb9f] = 32;
    rnr_mods_before_step(&mods, &machine);
    CHECK(r[0xc55] == 6 && r[0xc41] == 6); /* No second extended gap. */
    cpu->pc = 0x9917;
    rnr_mods_before_step(&mods, &machine);
    r[0xedf] = 0;
    cpu->pc = 0x92bd;
    r[0xbc2] = 1;
    rnr_mods_before_step(&mods, &machine);
    CHECK(!mods.jet_active);
    r[0xedf] = 6;
    cpu->pc = 0x9917;
    rnr_mods_before_step(&mods, &machine);
    cpu->pc = 0x92bd;
    r[0xbe1] = 3;
    rnr_mods_before_step(&mods, &machine);
    CHECK(!mods.jet_active);
    r[0xbff] = 2;
    r[0xdf5] = 2;
    r[0xee2] = r[0xeb0] = r[0xef4] = 1;
    cpu->pc = 0x9917;
    cpu->x = 3;
    rnr_mods_before_step(&mods, &machine);
    CHECK(!mods.jet_active); /* CPU */
    mods.driving = mods.seats = 4;
    rnr_mods_before_step(&mods, &machine);
    CHECK(mods.jet_active == 8);
    cpu->x = 0;
    cpu->pc = 0xb767;
    rnr_mods_before_step(&mods, &machine);
    CHECK(r[0xc55] == 6 && mods.jet_active == 8);
    CHECK(rnr_mods_set_drivers(&mods, 3, 0, 0) && !mods.jet_active);
    return 0;
}

static int test_pickup_notices(void) {
    RnrMods mods = {0};
    JSCPU *cpu = &machine.cpu;
    uint8_t *r = machine.wram;
    memset(&machine, 0, sizeof(machine));
    cpu->pbr = 0x80;
    cpu->pc = 0xe285;
    r[0xbff] = r[0x328] = 1;
    cpu->a = 0x23f9; /* Hazard */
    rnr_mods_before_step(&mods, &machine);
    CHECK(!mods.pickup[0].ticks);
    cpu->a = 0x23fd; /* Right half of refill */
    machine.scheduler.nmi_pending = 1;
    rnr_mods_before_step(&mods, &machine);
    CHECK(!mods.pickup[0].ticks);
    machine.scheduler.nmi_pending = 0;
    rnr_mods_before_step(&mods, &machine);
    CHECK(mods.pickup[0].tile == 0x3fc && mods.pickup[0].ticks == 60);
    CHECK(cpu->a == 0x23fd && !cpu->p && !r[0x13c2]);
    r[0xbd0] = 3;
    cpu->a = 0x23fe;
    rnr_mods_before_step(&mods, &machine);
    CHECK(!mods.pickup[3].ticks);
    r[0xbff] = 2;
    mods.seats = mods.driving = 4;
    rnr_mods_before_step(&mods, &machine);
    CHECK(mods.pickup[3].tile == 0x3fe && mods.pickup[3].ticks == 60);
    CHECK(rnr_mods_set_drivers(&mods, 3, 0, 0));
    CHECK(!mods.pickup[3].ticks && mods.pickup[0].ticks == 60);
    cpu->pbr = 0x81;
    cpu->pc = 0xde00;
    for (unsigned i = 0; i < 59; ++i) rnr_mods_before_step(&mods, &machine);
    CHECK(mods.pickup[0].ticks == 1);
    rnr_mods_before_step(&mods, &machine);
    CHECK(!mods.pickup[0].ticks && !mods.pickup[3].ticks);
    return 0;
}

static int test_drivers(void) {
    static const uint16_t excluded[] = {0x255, 0x31c, 0xf0e, 0x33b, 0xe25, 0xe26};
    static const uint16_t human[] = {0xaf63, 0xaf73, 0x9083, 0xb3bb, 0xb501};
    RnrMods mods = {0};
    JSCPU *cpu = &machine.cpu;
    uint8_t *r = machine.wram;
    unsigned i;
    cpu->pbr = 0x80;
    cpu->p = JS_P_M | JS_P_X;
    cpu->pc = 0xaf4c;
    r[0xbff] = 2;
    r[0xe27] = r[0xe28] = 1;
    r[0xe35] = r[0xe36] = 1;
    r[0xe39] = r[0xe3a] = 2;
    r[0xe3d] = r[0xe3e] = 1;
    CHECK(!rnr_mods_race_active(&mods, &machine));
    CHECK(!rnr_mods_set_drivers(NULL, 4, 1, 2));
    CHECK(rnr_mods_set_drivers(&mods, 4, 0x8000, 0x4000));
    CHECK(!rnr_mods_set_drivers(&mods, 1, 0, 0));
    CHECK(!rnr_mods_set_drivers(&mods, 5, 0, 0));
    CHECK(mods.seats == 4 && mods.pad[0] == 0x8000 && mods.pad[1] == 0x4000);
    rnr_mods_before_step(&mods, &machine);
    CHECK(!mods.driving && !mods.pressed[0] && !mods.pressed[1]);
    r[0x328] = 1;
    r[0xbff] = 1;
    CHECK(!rnr_mods_race_active(&mods, &machine));
    r[0xbff] = 2;
    for (i = 0; i < sizeof(excluded) / sizeof(*excluded); ++i) {
        r[excluded[i]] = 1;
        CHECK(!rnr_mods_race_active(&mods, &machine));
        rnr_mods_before_step(&mods, &machine);
        CHECK(!mods.driving && !r[0xe97] && !r[0xe98]);
        r[excluded[i]] = 0;
    }
    CHECK(rnr_mods_race_active(&mods, &machine));
    CHECK(rnr_mods_set_drivers(&mods, 3, 0xbf8f, 0xffff));
    CHECK(mods.pad[0] == 0x8080 && !mods.pad[1]);
    rnr_mods_before_step(&mods, &machine);
    CHECK(mods.driving == 3 && r[0xe27] == 1 && r[0xe28] == 1);
    CHECK(r[0xe97] == 1 && r[0xe9b] == 2 && r[0xeaf] == 1);
    CHECK(!r[0xe98] && !r[0xe9c] && !r[0xeb0]);
    r[0xe97] = 0;
    for (i = 0; i < sizeof(human) / sizeof(*human); ++i) {
        unsigned c;
        cpu->pc = human[i];
        for (c = 0; c < 4; ++c) {
            cpu->x = (uint16_t)c;
            cpu->p = JS_P_M | JS_P_X | JS_P_C;
            rnr_mods_before_step(&mods, &machine);
            CHECK(cpu->p == (JS_P_M | JS_P_X | JS_P_C | (c == 2 ? JS_P_Z : 0)));
        }
    }
    cpu->pc = 0xaf4c;
    rnr_mods_release_drivers(&mods);
    CHECK(rnr_mods_set_drivers(&mods, 4, 0x8100, 0x8220));
    rnr_mods_before_step(&mods, &machine);
    CHECK(mods.driving == 4 && !r[0xe97] && r[0xe98] == 1);
    cpu->pc = 0xafc9;
    cpu->x = 3;
    cpu->a = 0xaa00;
    rnr_mods_before_step(&mods, &machine);
    CHECK(cpu->a == 0xaa82 && cpu->y == 0x20);
    cpu->x = 2;
    rnr_mods_before_step(&mods, &machine);
    CHECK(cpu->a == 0xaa81 && !cpu->y);

    /* Include a tap that starts and ends between two race updates. */
    rnr_mods_release_drivers(&mods);
    CHECK(rnr_mods_set_drivers(&mods, 4, 0x4000, 0x40));
    CHECK(rnr_mods_set_drivers(&mods, 4, 0, 0));
    cpu->pc = 0xb029;
    machine.scheduler.nmi_pending = 1;
    rnr_mods_before_step(&mods, &machine);
    CHECK(cpu->a == 0xaa81 && !cpu->y);
    machine.scheduler.nmi_pending = 0;
    rnr_mods_before_step(&mods, &machine);
    CHECK(cpu->a == 0xaa40 && !cpu->y);
    rnr_mods_before_step(&mods, &machine);
    CHECK(cpu->a == 0xaa00 && !cpu->y);
    cpu->x = 3;
    rnr_mods_before_step(&mods, &machine);
    CHECK(cpu->a == 0xaa00 && cpu->y == 0x40);
    CHECK(rnr_mods_set_drivers(&mods, 4, 0x4000, 0x80));
    rnr_mods_release_drivers(&mods);
    CHECK(!mods.pad[0] && !mods.pad[1] && !mods.pressed[0] && !mods.pressed[1]);

    /* The speed option follows a human seat, including a mid-race swap. */
    CHECK(rnr_mods_set(&mods, 0, 75));
    cpu->pc = 0xa01d;
    cpu->a = r[0xbd4] = 40;
    rnr_mods_before_step(&mods, &machine);
    CHECK(r[0xbd4] == 30);
    /* P1/P2/P3 are done. Wait only while P4 has a human driver. */
    cpu->pc = 0x9aa7;
    cpu->p |= JS_P_Z;
    r[0xef4] = 2;
    rnr_mods_before_step(&mods, &machine);
    CHECK(!(cpu->p & JS_P_Z));
    CHECK(rnr_mods_set_drivers(&mods, 3, 0, 0));
    cpu->pc = 0xaf4c;
    rnr_mods_before_step(&mods, &machine);
    cpu->pc = 0x9aa7;
    cpu->p |= JS_P_Z;
    rnr_mods_before_step(&mods, &machine);
    CHECK(cpu->p & JS_P_Z);
    cpu->pc = 0xa01d;
    cpu->a = r[0xbd4] = 40;
    rnr_mods_before_step(&mods, &machine);
    CHECK(r[0xbd4] == 40);
    CHECK(rnr_mods_set_drivers(&mods, 2, 0xffff, 0xffff));
    cpu->pc = 0xaf4c;
    rnr_mods_before_step(&mods, &machine);
    CHECK(!mods.driving && !mods.seats && !mods.pad[0] && !mods.pad[1]);
    CHECK(r[0xe27] == 1 && r[0xe28] == 1);
    return 0;
}

int main(void) {
    RnrMods mods = {0};
    uint8_t *ram = machine.wram;
    machine.rom = fake_rom;
    machine.rom_size = sizeof(fake_rom);
    machine.cpu.pbr = 0x80;
    machine.cpu.p = JS_P_M | JS_P_X;
    machine.cpu.pc = 0x80b3;
    ram[0xbff] = 2;
    ram[0x299] = 1;
    ram[0x29b] = 7;
    fake_rom[0x2a5] = 8;
    fake_rom[0x2aa + 9] = 6;
    ram[0x13bf] = 7;
    rnr_mods_before_step(&mods, &machine);
    CHECK(ram[0x13bf] == 7);
    CHECK(rnr_mods_set(&mods, 2, 75));
    CHECK(!rnr_mods_set(&mods, 5, 110));
    CHECK(!rnr_mods_set(&mods, 37, 100)); /* Extra courses require the browser library. */
    CHECK(!rnr_mods_set(&mods, -1, 100));
    CHECK(!rnr_mods_set(&mods, 1, 120));
    CHECK(mods.circuit == 2 && mods.speed_percent == 75);
    ram[0xbff] = 0;
    rnr_mods_before_step(&mods, &machine);
    CHECK(ram[0x13bf] == 7);
    ram[0xbff] = 2;
    ram[0x31c] = 1;
    rnr_mods_before_step(&mods, &machine);
    CHECK(ram[0x13bf] == 7);
    ram[0x31c] = 0;
    ram[0x255] = 1;
    rnr_mods_before_step(&mods, &machine);
    CHECK(ram[0x13bf] == 7);
    ram[0x255] = 0;
    machine.cpu.pbr = 0x81;
    rnr_mods_before_step(&mods, &machine);
    CHECK(ram[0x13bf] == 7);
    machine.cpu.pbr = 0x80;
    ram[0x299] = 6;
    rnr_mods_before_step(&mods, &machine);
    CHECK(ram[0x13bf] == 7);
    ram[0x299] = 1;
    fake_rom[0x2aa + 9] = 37;
    rnr_mods_before_step(&mods, &machine);
    CHECK(ram[0x13bf] == 7);
    fake_rom[0x2aa + 9] = 6;
    rnr_mods_before_step(&mods, &machine);
    CHECK(ram[0x13bf] == 6 && ram[0x29b] == 7);

    machine.cpu.pc = 0xa01d;
    machine.cpu.a = 0x1128;
    machine.cpu.x = 1;
    ram[0xbd4] = 40;
    ram[0xe26] = 1;
    rnr_mods_before_step(&mods, &machine);
    CHECK(ram[0xbd4] == 40);
    ram[0xe26] = 0;
    ram[0xbff] = 1;
    rnr_mods_before_step(&mods, &machine);
    CHECK(ram[0xbd4] == 40);
    ram[0xbff] = 2;
    ram[0x31c] = 1;
    rnr_mods_before_step(&mods, &machine);
    CHECK(ram[0xbd4] == 40);
    ram[0x31c] = 0;
    machine.cpu.x = 0;
    rnr_mods_before_step(&mods, &machine);
    rnr_mods_before_step(&mods, &machine);
    CHECK(ram[0xbd4] == 30 && machine.cpu.a == 0x1128);
    CHECK(rnr_mods_set(&mods, 0, 110));
    ram[0xbd4] = 40;
    rnr_mods_before_step(&mods, &machine);
    CHECK(ram[0xbd4] == 44);
    machine.cpu.a = 47;
    ram[0xbd4] = 47;
    rnr_mods_before_step(&mods, &machine);
    CHECK(ram[0xbd4] == 48);
    CHECK(rnr_mods_set(&mods, 0, 100));
    ram[0xbd4] = 47;
    rnr_mods_before_step(&mods, &machine);
    CHECK(ram[0xbd4] == 47);
    CHECK(test_drivers() == 0);
    CHECK(test_menu_turns() == 0);
    CHECK(test_profiles() == 0);
    CHECK(test_roster() == 0);
    CHECK(test_hero_card() == 0);
    CHECK(test_hero_display() == 0);
    CHECK(test_asset_pack() == 0);
    CHECK(test_custom_drivers() == 0);
    CHECK(test_gameplay() == 0);
    CHECK(test_pickup_notices() == 0);
    CHECK(test_jet_shortcuts() == 0);
#if defined(_WIN32) && !defined(RNR_LIBRARY)
    CHECK(test_desktop_schedule() == 0);
#endif
    return test_qualification();
}
