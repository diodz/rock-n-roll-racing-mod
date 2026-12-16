/* Deterministic sample/parameter test. No game data or driver required.
   The reference DSP only appears in this comparison executable. */
#include "rnr_mixer15.h"
#include "v10_2_audio/dsp/project_static_dsp.h"
#include <inttypes.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static js_dsp_v10_33 reference;
static RnrMixer15 mix, silent, saved;
static uint8_t source[65536], known[8192], ram[65536], muted[65536], bookmark[65536];
static uint64_t delivered, audible;
static uint32_t seed = 0x95a829c3u;

#define CHECK(test) do { if (!(test)) { \
    fprintf(stderr, "line %d at tick %" PRIu64 ": %s\n", __LINE__, mix.ticks, #test); \
    exit(EXIT_FAILURE); } } while (0)

static uint32_t random_word(void) {
    seed ^= seed << 13;
    seed ^= seed >> 17;
    seed ^= seed << 5;
    return seed;
}

static void put(uint16_t a, uint8_t x) {
    ram[a] = source[a] = muted[a] = x;
}

static void wr(unsigned address, unsigned x) {
    uint8_t reg = (uint8_t)address, value = (uint8_t)x;
    CHECK(!js_dsp_v10_33_write_register(&reference, reg, value));
    rnr_mixer15_write(&mix, reg, value);
    rnr_mixer15_write(&silent, reg, value);
    CHECK(rnr_mixer15_read(&mix, reg) == reference.regs[reg & 127]);
}

static void accept(void *ctx, int16_t left, int16_t right) {
    int16_t pair[2];
    CHECK(ctx == &mix);
    CHECK(mix.ticks == 32 * delivered + 28);
    CHECK(js_dsp_v10_33_pcm_read(&reference, pair, 1) == 1);
    CHECK(left == pair[0] && right == pair[1]);
    ++delivered;
    if (left || right) ++audible;
}

static void compare(unsigned delta) {
    uint64_t end = mix.ticks + delta;
    CHECK(!js_dsp_v10_33_step_smp_cycles(&reference, delta));
    CHECK(rnr_mixer15_until(&mix, ram, end, accept, &mix));
    /* Exercise bulk and partial renders independently. */
    CHECK(rnr_mixer15_until(&silent, muted, silent.ticks + delta / 2, NULL, NULL));
    CHECK(rnr_mixer15_until(&silent, muted, end, NULL, NULL));
    CHECK(!memcmp(&silent, &mix, sizeof(mix)));
    CHECK(mix.ticks == end && mix.frames == delivered);
    CHECK(mix.groups == reference.brr_groups_decoded);
    CHECK(!js_dsp_v10_33_pcm_available(&reference));
    CHECK(!memcmp(mix.regs, reference.regs, sizeof(mix.regs)));
    CHECK(mix.counter == reference.counter && mix.noise == reference.noise_lfsr);
    CHECK(mix.delay_offset == reference.echo_offset);
    CHECK(mix.pitch == reference.pitch && mix.sample == reference.voice_output);
    for (unsigned i = 0; i < 8; ++i) {
        const RnrVoice15 *n = &mix.voices[i];
        const js_dsp_voice_v10_33 *v = &reference.voices[i];
        CHECK(n->block == v->brr_address && n->offset == v->brr_offset);
        CHECK(n->position == v->interpolation_position && n->cursor == v->buffer_pos);
        CHECK(n->level == v->envelope && n->mode == v->envelope_mode);
        CHECK(n->active == v->active && n->delay == v->key_on_delay);
        CHECK(!memcmp(n->wave, v->sample_buffer, sizeof(n->wave)));
    }
}

static void checkpoint(void) {
    CHECK(!memcmp(source, ram, sizeof(ram)) && !memcmp(muted, ram, sizeof(ram)));
    CHECK(rnr_mixer15_valid(&mix));
    memcpy(&saved, &mix, sizeof(mix));
    memcpy(bookmark, ram, sizeof(ram));
    rnr_mixer15_write(&mix, 0x4c, 255);
    CHECK(rnr_mixer15_until(&mix, ram, mix.ticks + 911, NULL, NULL));
    memcpy(&mix, &saved, sizeof(mix));
    memcpy(ram, bookmark, sizeof(ram));
}

static void invalid(void) {
    CHECK(!rnr_mixer15_valid(NULL));
    CHECK(!rnr_mixer15_until(NULL, ram, 0, NULL, NULL));
    CHECK(!rnr_mixer15_until(&mix, NULL, mix.ticks, NULL, NULL));
    CHECK(!rnr_mixer15_until(&mix, ram, mix.ticks - 1, NULL, NULL));
    CHECK(!memcmp(&mix, &saved, sizeof(mix)));
#define CORRUPT(field, value) do { \
    memcpy(&mix, &saved, sizeof(mix)); mix.field = (value); \
    CHECK(!rnr_mixer15_valid(&mix)); \
    CHECK(!rnr_mixer15_until(&mix, ram, mix.ticks + 64, NULL, NULL)); \
} while (0)
    CORRUPT(head, 8);
    CORRUPT(delay_bytes, 65535);
    CORRUPT(delay_address, 1);
    CORRUPT(frames, 0);
    CORRUPT(wet[1], INT32_MAX);
    for (unsigned i = 0; i < 8; ++i) {
        CORRUPT(voices[i].cursor, 255);
        CORRUPT(voices[i].cursor, 1);
        CORRUPT(voices[i].position, 32768);
        CORRUPT(voices[i].delay, 6);
        CORRUPT(voices[i].level, 2048);
        CORRUPT(voices[i].offset, 8);
        CORRUPT(voices[i].mode, 4);
    }
#undef CORRUPT
    memcpy(&mix, &saved, sizeof(mix));
    CHECK(!memcmp(ram, bookmark, sizeof(ram)));
}

int main(void) {
    memset(known, 255, sizeof(known));
    js_dsp_v10_33_power_on(&reference, source, known);
    rnr_mixer15_reset(&mix);
    rnr_mixer15_reset(&silent);
    compare(27);
    CHECK(delivered == 0);
    compare(1);
    CHECK(delivered == 1 && !audible);
    /* Fill the reference's FIR history with known zeroes before enabling
       nonzero taps and feedback on the first live notes. */
    compare(4 + 8 * 32);
    for (unsigned i = 0; i < 65536; ++i) put((uint16_t)i, (uint8_t)random_word());
    /* Eight two-block instruments. Voice zero crosses the end of the
       bank, allowing a live stream write to straddle a BRR fetch. */
    for (unsigned i = 0; i < 8; ++i) {
        uint16_t a = i ? (uint16_t)(0x5000 + 18 * i) : 0xfffc;
        uint16_t d = (uint16_t)(0x3800 + i * 4);
        put(d, (uint8_t)a); put(d + 1, (uint8_t)(a >> 8));
        put(d + 2, (uint8_t)a); put(d + 3, (uint8_t)(a >> 8));
        put(a, (uint8_t)(0x80 + 4 * i)); put((uint16_t)(a + 9), (uint8_t)(0xcf - 4 * i));
        unsigned b = i * 16;
        wr(b, 80 + i); wr(b + 1, 180 - i);
        wr(b + 2, i * 43); wr(b + 3, 2 + i * 5);
        wr(b + 4, i); wr(b + 5, i & 1 ? 0xbf : 0);
        wr(b + 6, 0x6e); wr(b + 7, 100 + i); wr(b + 15, 27 + i * 3);
    }
    wr(0x5d, 0x38); wr(0x6d, 0xb0); wr(0x7d, 3);
    wr(0x0c, 121); wr(0x1c, 119); wr(0x2c, 57); wr(0x3c, 47);
    wr(0x0d, 0xb1); wr(0x4d, 159); wr(0x3d, 64); wr(0x2d, 14);
    wr(0x6c, 0x1b); wr(0x4c, 255);
    for (unsigned i = 0; i < 32; ++i) {
        compare(1025);
        checkpoint();
    }
    for (unsigned i = 0; i < 8; ++i) CHECK(mix.voices[i].active);
    CHECK(audible > 900);
    for (unsigned i = 0; i < 30000; ++i) {
        uint32_t x = random_word();
        if (x & 1) wr(x >> 8, x >> 16);
        else put((uint16_t)(x >> 8), (uint8_t)(x >> 24));
        if (i % 97 == 0) wr(0x4c, random_word());
        if (i % 193 == 0) wr(0x6c, random_word() & 63);
        compare((x >> 1) % 183);
        if (i % 277 == 0) checkpoint();
    }
    compare(8191 * 32);
    checkpoint();
    invalid();
    CHECK(audible > 10000 && mix.groups > 10000);
    printf("PASS %" PRIu64 " stereo frames (%" PRIu64 " audible), %" PRIu64
           " BRR groups, timed commands, echo RAM, rollback, invalid saves, %zu state bytes\n",
           delivered, audible, mix.groups, sizeof(mix));
    return 0;
}
