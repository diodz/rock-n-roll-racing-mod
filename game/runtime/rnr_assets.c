#include "rnr_assets.h"
#include "rnr_rom_audit.h"
#include "rnr_gameplay.h"
#include "rnr_roster.h"
#include <stdlib.h>
#include <string.h>

enum { FRAME_COUNT = 230, VOICE_COUNT = 40, FRAME_BYTES = 0x480,
       VOICE_DIRECTORY = 0x20b49, FRAME_BASE = 0x50000, DIRECTORY = 0x98000 };

static unsigned word(const uint8_t *p) {
    return p[0] | ((unsigned)p[1] << 8);
}
static unsigned address(const uint8_t *p) {
    return word(p) | ((unsigned)p[2] << 16);
}
static uint32_t dword(const uint8_t *p) {
    return word(p) | ((uint32_t)word(p + 2) << 16);
}
static unsigned portrait_size(unsigned id) {
    return id <= 0x45u || (id >= 0x4du && id <= 0x53u) ? 2048u : 32u;
}
static unsigned voice_start(const uint8_t *image, unsigned id) {
#ifdef RNR_ROM_AUDIT
    rnr_rom_mark(RNR_DIRECT, VOICE_DIRECTORY + 3u * id, 3);
#endif
    return VOICE_DIRECTORY + address(RNR_TABLE(image, VOICE_DIRECTORY + 3u * id));
}

static int label_ok(const uint8_t *s, unsigned length) {
    unsigned i, letters = 0;
    for (i = 0; i < length; ++i) {
        unsigned c = s[i];
        if ((c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9')) ++letters;
        else if (c != ' ' && c != '-' && c != '.' && c != 39) return 0;
    }
    return letters && s[0] != ' ';
}

static int add_driver(RnrAssets *a, unsigned id, const uint8_t *data, unsigned n) {
    unsigned i, role, slot = id - RNR_ROSTER;
    if (slot != a->custom_count || slot >= RNR_CUSTOM_LIMIT || n < RNR_CUSTOM_HEADER) return 0;
    /* The browser-only 128px indexed portrait follows the optional BRR sample. */
    if (data[25] & 128u) {
        if (n < RNR_CUSTOM_HEADER + 8192u) return 0;
        n -= 8192u;
    }
    role = data[25] & RNR_ROLE_MASK;
    if (rnr_driver_ability(data) > RNR_RESERVE || n > RNR_CUSTOM_HEADER + 4095u ||
        (n - RNR_CUSTOM_HEADER) % 9u ||
        !label_ok(data, 15) || !label_ok(data + 15, 10) || role > 8 ||
        data[26] > 4 || data[27] > 24 || data[28] > 16 || data[29] > 3) return 0;
    for (i = 0; i < slot; ++i)
        if (!memcmp(a->custom[i], data, 15) ||
            (role && role == (a->custom[i][25] & RNR_ROLE_MASK))) return 0;
    for (i = RNR_CUSTOM_HEADER; i < n; i += 9)
        if ((data[i] & 3u) != (unsigned)(i + 9u == n)) return 0;
    a->custom[slot] = data;
    a->voice_size[slot] = (uint16_t)(n - RNR_CUSTOM_HEADER);
    ++a->custom_count;
    return 1;
}

int rnr_assets_load(RnrAssets **out, uint8_t *image, const uint8_t *pack,
                    size_t size, const uint8_t digest[32]) {
    const uint8_t *frames[FRAME_COUNT] = {0}, *voices[VOICE_COUNT] = {0};
    static const char hex[] = "0123456789abcdef";
    unsigned i, count;
    size_t pos = 12;
    RnrAssets *assets;
    uint8_t *storage;
    if (!out || !image || !pack || !digest || size < pos || size > RNR_PACK_LIMIT ||
        memcmp(pack, "RNRPACK1", 8u)) return 0;
    count = dword(pack + 8);
    if (!count) return size == pos;
    if (count > FRAME_COUNT + VOICE_COUNT + RNR_PORTRAIT_LAST - RNR_PORTRAIT_FIRST + 1u +
                sizeof assets->laps + RNR_CUSTOM_LIMIT) return 0;
    assets = (RnrAssets *)calloc(1, sizeof(*assets) + size);
    if (!assets) return 0;
    storage = (uint8_t *)(assets + 1);
    memcpy(storage, pack, size);
    for (i = 0; i < count; ++i) {
        unsigned kind, id, n;
        const uint8_t *data;
        if (size - pos < 12u) goto invalid;
        kind = dword(storage + pos);
        id = dword(storage + pos + 4u);
        n = dword(storage + pos + 8u);
        pos += 12u;
        if (n > size - pos) goto invalid;
        data = storage + pos;
        pos += n;
#ifdef RNR_LIBRARY
        /* Only laps, tuning and added drivers are inert during the intro. */
        if (kind != 4u && kind != 5u && kind != 6u) assets->replaces_media = 1;
#endif
        if (kind == 1u) {
            const uint8_t *entry;
            unsigned source;
            if (id < RNR_PORTRAIT_FIRST || id > RNR_PORTRAIT_LAST ||
                assets->resource[id] || n != portrait_size(id)) goto invalid;
#ifdef RNR_ROM_AUDIT
            rnr_rom_mark(RNR_DIRECT, DIRECTORY + 4u * id, 4);
#endif
            entry = RNR_TABLE(image, DIRECTORY + 4u * id);
            source = DIRECTORY + word(entry) + 0x8000u * word(entry + 2);
#ifdef RNR_ROM_AUDIT
            if (source <= JSV10_2_ROM_SIZE - 2u) rnr_rom_mark(RNR_DIRECT, source, 2);
#endif
            if (source > JSV10_2_ROM_SIZE - 2u || word(RNR_TABLE(image, source)) != n) goto invalid;
            assets->source[id] = source;
            assets->resource[id] = data;
        } else if (kind == 2u) {
            if (id >= FRAME_COUNT || frames[id] || n != FRAME_BYTES) goto invalid;
            frames[id] = data;
        } else if (kind == 3u) {
            unsigned start, end, j;
            if (id >= VOICE_COUNT || voices[id]) goto invalid;
            start = voice_start(image, id);
            end = voice_start(image, id + 1u);
            if (start < 0x20bc4u || end > FRAME_BASE || end <= start ||
                n != end - start || n % 9u) goto invalid;
            /* No loop points. END belongs only on the final BRR block. */
            for (j = 0u; j < n; j += 9u)
                if ((data[j] & 3u) != (unsigned)(j + 9u == n)) goto invalid;
            voices[id] = data;
        } else if (kind == 4u) {
            if (!rnr_known_course(id) || assets->laps[id] || n != 1u ||
                data[0] < 1u || data[0] > 9u) goto invalid;
            assets->laps[id] = data[0];
        } else if (kind == 5u) {
            if (id != 1u || assets->gameplay || n != RNR_GAMEPLAY_SIZE ||
                !rnr_gameplay_valid(data)) goto invalid;
            assets->gameplay = data;
        } else if (kind == 6u) {
            if (!add_driver(assets, id, data, n)) goto invalid;
        } else goto invalid;
    }
    if (pos != size) goto invalid;

    /* Only constant-length, non-executable payloads can be replaced in
       this copy. Preserve all directory bytes, bus reads and DMA timing. */
    for (i = 0; i < FRAME_COUNT; ++i)
        if (frames[i]) memcpy(RNR_TABLE(image, FRAME_BASE + FRAME_BYTES * i), frames[i], FRAME_BYTES);
    for (i = 0; i < VOICE_COUNT; ++i) {
        if (voices[i]) {
            unsigned start = voice_start(image, i);
            memcpy(RNR_TABLE(image, start), voices[i], voice_start(image, i + 1u) - start);
        }
    }
    if (assets->gameplay) rnr_gameplay_tables(image, assets->gameplay);
    memcpy(assets->digest, digest, 32u);
    for (i = 0; i < 32; ++i) {
        assets->id[2*i] = hex[digest[i] >> 4];
        assets->id[2*i+1] = hex[digest[i] & 15u];
    }
    *out = assets;
    return 1;
invalid:
    free(assets);
    return 0;
}

/* At both LZSS returns the original source and destination remain on the
   stack. Wait for every original read, ring update and output byte. */
void rnr_assets_after_decode(const RnrAssets *assets, JSV10_2Machine *m) {
    const JSCPU *cpu = &m->cpu;
    const uint8_t *stack;
    uint32_t source;
    unsigned id, dest, n;
    if (cpu->e || (cpu->p & (JS_P_M | JS_P_X)) || cpu->s > 0x1ff3u ||
        m->scheduler.nmi_pending || m->scheduler.nmi_signal ||
        (m->scheduler.irq_source && !(cpu->p & JS_P_I))) return;
    stack = m->wram + cpu->s;
    if (!js_v10_2_lorom_offset(address(stack + 9), &source)) return;
    for (id = RNR_PORTRAIT_FIRST; id <= RNR_PORTRAIT_LAST; ++id)
        if (assets->resource[id] && assets->source[id] == source) break;
    if (id > RNR_PORTRAIT_LAST) return;
    dest = word(stack + 7);
    n = portrait_size(id);
    if (cpu->pc == 0x85b5u) {
        /* Portrait tiles and palettes use bank $7E. The last write has
           happened, but the destination pointer is not incremented yet. */
        if (cpu->d > 0x1fc4u || dest < 0x2000u || dest + n > 0x10000u ||
            address(m->wram + cpu->d + 0x38u) != 0x7e0000u + dest + n - 1u) return;
        memcpy(m->wram + dest, assets->resource[id], n);
    } else if (cpu->pc == 0x8458u) {
        dest *= 2u; /* VRAM word address */
        if (dest + n > JSV10_2_VRAM_BYTES || m->ppu.vram_remap ||
            m->ppu.vram_increment != 1 || m->ppu.vram_address != ((dest+n)/2u & 0x7fffu)) return;
#ifdef __EMSCRIPTEN__
        js_v10_2_ppu_flush_rows(&m->ppu);
#endif
        memcpy(m->ppu.vram + dest, assets->resource[id], n);
    }
}
