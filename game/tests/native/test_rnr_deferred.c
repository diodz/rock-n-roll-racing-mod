/* Run with python -B scripts/deferred_check.py. Exercise the real WASM
   renderer and PPU ports without any imported tiles or game code. */
#include "rnr_roster.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

/* No hero overlay in the synthetic race. */
unsigned rnr_hero_row(const JSV10_2Ppu *p, unsigned y, uint16_t tiles[RNR_HERO_COLUMNS]) {
    (void)p; (void)y; (void)tiles;
    return 0;
}

enum Path { EAGER, LAZY, REPLAY, DISCARD };
static JSV10_2Ppu p, reference;
static JSV10_2PpuAccess bus;
static uint8_t output[JSV10_2_FRAME_BYTES], untouched[JSV10_2_FRAME_BYTES];
static unsigned port, burst;
static enum Path path;

#define CHECK(expr) do { if (!(expr)) { \
    fprintf(stderr, "path %d, port $%04x, burst %u, line %u, check %d failed: %s\n", \
            path, port, burst, bus.scanline, __LINE__, #expr); exit(1); \
} } while (0)

static void write_reg(unsigned address, unsigned value) {
    CHECK(js_v10_2_ppu_write(&p, address, value, &bus) == JSV10_2_PPU_OK);
}

static void status(unsigned flags) {
    uint8_t value;
    CHECK(js_v10_2_ppu_read(&p, 0x213e, &bus, &value) == JSV10_2_PPU_OK);
    CHECK(value == (flags | 1));
}

static void setup(unsigned height) {
    js_v10_2_ppu_power_on(&p);
    bus = (JSV10_2PpuAccess){.vblank_start=height+1, .nmi_scanline=height+1, .hclock=1104};
    memset(output, 0xa5, sizeof(output));
    memset(p.framebuffer, 0xa5, sizeof(p.framebuffer));
    write_reg(0x2133, height == 239 ? 4 : 0);
    write_reg(0x2105, 1);
    write_reg(0x2107, 8);   /* BG1 map at $1000, striped tile at $0000. */
    write_reg(0x212c, 0x11);
    write_reg(0x2101, 0x41); /* Small 8, large 64, OBJ tiles at word $2000. */
    for (unsigned y = 0; y < 8; ++y) {
        p.vram[2*y] = 0xaa;
        p.vram[2*y+1] = 0x55;
        p.vram[0x4000+2*y] = 0xff;
    }
    p.cgram[1] = 31; p.cgram[2] = 992; p.cgram[3] = 1023; p.cgram[129] = 31744;
    for (unsigned i = 0; i < 128; ++i) {
        p.oam[4*i] = i == 31 ? 24 : 64 + (i % 33)*4;
        p.oam[4*i+1] = i < 33 ? 8 : i < 50 ? 48 : i < 95 ? 145 : height-4;
        p.oam[4*i+3] = 0x30;
    }
    p.oam[512+8] = 2;  /* Only sprite 32 is large. */
    write_reg(0x2100, 15);
}

/* Rewrite the same byte on separate lines. The middle band must use the
   intermediate value even if the final value matches the initial one. */
static void after_row(unsigned y) {
    switch (y) {
    case 8:
        /* The old row skipped sprite 32. Rotate to include it, then read
           the old flags before the next scanline evaluates the new order. */
        write_reg(0x2102, 1);
        write_reg(0x2103, 0x80);
        status(0x40);
        break;
    case 9:
        write_reg(0x2102, 0);
        write_reg(0x2103, 0);
        write_reg(0x2101, 1);
        status(0xc0);
        break;
    case 10:
        write_reg(0x2101, 0x61); /* Now even the small sprites are 16 wide. */
        status(0x40);
        break;
    case 12: case 14:
        if (port == 0x2104) {
            write_reg(0x2100, 0x80);
            write_reg(0x2102, 31*2);
            write_reg(0x2104, 24);
            write_reg(0x2104, y == 12 ? 96 : 8);
            write_reg(0x2100, 15);
        }
        status(port == 0x2104 && y == 14 ? 0x80 : 0xc0);
        break;
    case 13: status(port == 0x2104 ? 0x80 : 0xc0); break;
    case 15: status(0xc0); break;
    case 39: case 47:
        if (y == 47) status(0);
        if (port == 0x2118 || port == 0x2119) {
            write_reg(0x2100, 0x80);
            write_reg(0x2116, !!burst);
            if (burst) {
                /* Wrap at word $8000, overwriting BG1's stripe pattern. */
                write_reg(0x2117, 0x70);
                if (y == 39)
                    for (unsigned i = 0; i < burst; ++i) write_reg(port, 0x55);
            } else {
                write_reg(0x2117, 0);
                if (port == 0x2118) write_reg(port, y == 39 ? 0 : 0xaa);
                else write_reg(port, y == 39 ? 0xff : 0x55);
            }
            write_reg(0x2100, 15);
        } else if (port == 0x2122) {
            write_reg(0x2121, 1);
            write_reg(0x2122, y == 39 ? 0xff : 31);
            write_reg(0x2122, y == 39 ? 0x7f : 0);
        }
        break;
    case 48: status(0x80); break;
    case 72: write_reg(0x2100, 0x80); break;
    case 78: write_reg(0x2100, 15); break;
    default: break;
    }
    if (y >= 80) {
        write_reg(0x210d, y & 7);
        write_reg(0x210d, 0);
        write_reg(0x210e, y >> 3);
        write_reg(0x210e, 0);
    }
}

static unsigned pixel(unsigned x, unsigned y) {
    unsigned i = 2*(256*y+x);
    return output[i] | output[i+1] << 8;
}

/* Jump from an overflowing row to an empty row. Falling back to immediate
   rendering must keep the skipped rows untouched and reset both flags. */
static void discontinuity(void) {
    path = LAZY;
    port = 0;
    js_v10_2_ppu_defer(1);
    js_v10_2_ppu_skip_pixels(0);
    setup(224);
    write_reg(0x2101, 0x61);
    for (unsigned y = 0; y <= 8; ++y)
        CHECK(js_v10_2_ppu_render_scanline(&p, y+1, y));
    bus.scanline = 48;
    CHECK(js_v10_2_ppu_render_scanline(&p, 48, 47));
    status(0);
    js_v10_2_ppu_publish(&p, output);
    CHECK(!js_v10_2_ppu_deferred());
    CHECK(pixel(24, 8) == 31744 && pixel(24, 9) == 0xa5a5 && pixel(24, 47) == 31);
    js_v10_2_ppu_skip_pixels(1);
    CHECK(js_v10_2_ppu_render_scanline(&p, 10, 9));
    js_v10_2_ppu_skip_pixels(0);
    CHECK(p.range_over && p.time_over && !memcmp(output, p.framebuffer, sizeof(output)));
}

static void frame(enum Path mode, unsigned height) {
    path = mode;
    js_v10_2_ppu_defer(mode == LAZY || mode == DISCARD);
    js_v10_2_ppu_skip_pixels(mode == REPLAY);
    setup(height);
    for (unsigned y = 0; y < height; ++y) {
        bus.scanline = y + 1;
        CHECK(js_v10_2_ppu_render_scanline(&p, y+1, y));
        after_row(y);
    }
    js_v10_2_ppu_publish(&p, output);
    CHECK(p.range_over && p.time_over); /* Last line was never read. */
    CHECK(!!js_v10_2_ppu_deferred() == ((mode == LAZY || mode == DISCARD) && burst <= 4096));
    if (mode == REPLAY || js_v10_2_ppu_deferred()) {
        CHECK(!memcmp(untouched, output, sizeof(output)));
        CHECK(!memcmp(untouched, p.framebuffer, sizeof(output)));
    }
    /* VBlank can change live registers before a Classic frame is requested.
       Rendering must recover both the old image and these new settings. */
    bus.scanline = height + 1;
    write_reg(0x2100, 0x80);
    write_reg(0x2101, 0);
    if (mode == DISCARD) {
        js_v10_2_ppu_defer(0);
        CHECK(!js_v10_2_ppu_deferred());
    }
    js_v10_2_ppu_flush_rows(&p);
    CHECK(!js_v10_2_ppu_deferred());
    if (mode == REPLAY || mode == DISCARD) {
        CHECK(!memcmp(untouched, output, sizeof(output)));
        CHECK(!memcmp(untouched, p.framebuffer, sizeof(output)));
    } else {
        CHECK(!memcmp(p.framebuffer, output, sizeof(output)));
        CHECK(pixel(24, 12) == 31744);
        CHECK(pixel(24, 13) == (port == 0x2104 ? 31 : 31744));
        CHECK(pixel(24, 15) == 31744);
        CHECK(pixel(0, 39) == 31);
        CHECK(pixel(0, 47) == (port == 0x2118 ? 0 : port == 0x2119 ? 1023 :
                              port == 0x2122 ? 32767 : 31));
        CHECK(pixel(0, 55) == (burst ? 0 : 31));
        CHECK(pixel(0, 74) == 0 && pixel(0, 81) != pixel(0, 82));
    }
    if (mode == EAGER) reference = p;
    else {
        CHECK(!memcmp(&p, &reference, offsetof(JSV10_2Ppu, framebuffer)));
        size_t tail = offsetof(JSV10_2Ppu, frame_count);
        CHECK(!memcmp((uint8_t *)&p+tail, (uint8_t *)&reference+tail, sizeof(p)-tail));
        if (mode == LAZY) CHECK(!memcmp(output, reference.framebuffer, sizeof(output)));
    }
}

int main(void) {
    memset(untouched, 0xa5, sizeof(untouched));
    const unsigned ports[] = {0, 0x2104, 0x2118, 0x2119, 0x2122};
    for (unsigned i = 0; i < sizeof(ports)/sizeof(*ports); ++i) {
        port = ports[i];
        for (unsigned height = 224; height <= 239; height += 15) {
            frame(EAGER, height);
            frame(LAZY, height);
            frame(DISCARD, height);
            frame(REPLAY, height);
        }
    }
    port = 0x2118;
    for (burst = 4096; burst <= 4097; ++burst) {
        frame(EAGER, 224);
        frame(LAZY, 224);
        frame(REPLAY, 224);
    }
    burst = 0;
    discontinuity();
    puts("WASM scanlines passed: OBJ status, repeated writes, 4096/4097-byte boundary, fallback, discard and replay.");
    return 0;
}
