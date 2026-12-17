#include "rnr_mixer15.h"
#include "v10_2_audio/dsp/gaussian_table_v10_32.inc"
#include <limits.h>
#include <string.h>

/* The fixed-point audio math and event cutoffs follow the project's
   project_static_dsp.c reference. Each normal pass renders eight voices
   and one stereo frame. Only a control change, stream write or checkpoint
   inside a sample needs a partial pass. No polling, PCM FIFO or bus state. */
_Static_assert(sizeof(RnrMixer15) <= 1024, "Keep snapshot and rollback cost bounded");

enum { RELEASE, ATTACK, DECAY, SUSTAIN };
enum {
    MAIN_L = 0x0c, MAIN_R = 0x1c, WET_L = 0x2c, WET_R = 0x3c,
    ON = 0x4c, OFF = 0x5c, FLAGS = 0x6c, ENDED = 0x7c,
    FEEDBACK = 0x0d, MODULATE = 0x2d, NOISE = 0x3d, SEND = 0x4d,
    DIRECTORY = 0x5d, DELAY_PAGE = 0x6d, DELAY_LENGTH = 0x7d
};

void rnr_mixer15_reset(RnrMixer15 *m) {
    memset(m, 0, sizeof(*m));
    m->noise = 0x4000;
    m->regs[FLAGS] = 0xe0;
}

int rnr_mixer15_valid(const RnrMixer15 *m) {
    if (!m || m->frames != (m->ticks >> 5) + ((m->ticks & 31) >= 28) ||
        m->head >= 8 || m->write_echo > 1 || m->counter >= 0x7800 ||
        !m->noise || m->noise > 0x7fff || m->pitch > 0x7fff ||
        (m->delay_bytes & ~0x7800) || (m->delay_offset & 3) ||
        (m->delay_offset && m->delay_offset >= m->delay_bytes) ||
        (m->delay_address & 3)) return 0;
    for (unsigned c = 0; c < 2; ++c)
        if (m->wet[c] < -8 * 32768 || m->wet[c] > 8 * 32768) return 0;
    for (unsigned i = 0; i < 8; ++i) {
        const RnrVoice15 *v = &m->voices[i];
        if (v->mode > SUSTAIN || v->delay > 5 || v->active > 1 ||
            v->position > 0x7fff || v->cursor > 8 || (v->cursor & 3) ||
            v->level < 0 || v->level > 0x7ff ||
            (v->active ? v->offset > 7 || !(v->offset & 1) : v->offset != 0))
            return 0;
    }
    return 1;
}

void rnr_mixer15_write(RnrMixer15 *m, uint8_t reg, uint8_t value) {
    reg &= 127;
    m->regs[reg] = value;
    if ((reg & 15) == 8) m->level = value;
    if ((reg & 15) == 9) m->output = value;
    if (reg == ON) m->pending = value;
    if (reg == ENDED) m->ends = m->regs[ENDED] = 0;
}

uint8_t rnr_mixer15_read(const RnrMixer15 *m, uint8_t reg) {
    return m->regs[reg & 127];
}

static inline int16_t clip(int32_t x) {
    return (int16_t)(x > INT16_MAX ? INT16_MAX : x < INT16_MIN ? INT16_MIN : x);
}

static inline int16_t even(int32_t x) {
    return (int16_t)(clip(x) & ~1);
}

static inline uint16_t word(const uint8_t *ram, uint16_t address) {
    return (uint16_t)(ram[address] | (ram[(uint16_t)(address + 1)] << 8));
}

/* The twelve-sample ring has room for both predictor history and all four
   Gaussian interpolation taps. Saturate before doubling, then wrap to 16 bits.
   Use products rather than left-shifting negative predictor values. */
static void decode(RnrMixer15 *m, RnrVoice15 *v, const uint8_t *ram, unsigned bit) {
    uint16_t packed = (uint16_t)((m->packed << 8) | ram[(uint16_t)(v->block + v->offset + 1)]);
    unsigned shift = m->header >> 4;
    int a = v->wave[v->cursor ? v->cursor - 1 : 11] >> 1;
    int b = v->wave[v->cursor ? v->cursor - 2 : 10] >> 1;
    for (unsigned i = 0; i < 4; ++i) {
        int nibble = (int16_t)packed >> 12;
        packed = (uint16_t)(packed << 4);
        int x = shift < 13 ? (nibble * (1 << shift)) >> 1 : nibble < 0 ? -2048 : 0;
        switch (m->header & 12) {
            case 4: x += a + (-a >> 4); break;
            case 8: x += 2 * a + (-3 * a >> 5) - b + (b >> 4); break;
            case 12: x += 2 * a + (-13 * a >> 6) - b + (3 * b >> 4); break;
        }
        v->wave[v->cursor + i] = (int16_t)(2 * clip(x));
        b = a;
        a = v->wave[v->cursor + i] >> 1;
    }
    v->cursor = v->cursor == 8 ? 0 : (uint8_t)(v->cursor + 4);
    ++m->groups;
    if (v->offset == 7) {
        if (m->header & 1) {
            v->block = m->next;
            m->loop = (uint8_t)bit;
        } else v->block = (uint16_t)(v->block + 9);
        v->offset = 1;
    } else v->offset += 2;
}

static inline int interpolate(const RnrVoice15 *v) {
    const int16_t *g = js_v10_32_gaussian_table;
    unsigned off = (v->position >> 4) & 255;
    unsigned k = v->cursor + (v->position >> 12);
    int x = (g[255 - off] * v->wave[k % 12]) >> 11;
    x += (g[511 - off] * v->wave[(k + 1) % 12]) >> 11;
    x += (g[256 + off] * v->wave[(k + 2) % 12]) >> 11;
    /* The first three taps wrap before the fourth and final saturation. */
    return even((int16_t)x + ((g[off] * v->wave[(k + 3) % 12]) >> 11));
}

static inline int pulse(const RnrMixer15 *m, unsigned rate) {
    static const uint16_t periods[] = {
        65535,2048,1536,1280,1024,768,640,512,384,320,256,192,160,128,96,80,
        64,48,40,32,24,20,16,12,10,8,6,5,4,3,2,1
    };
    static const uint16_t offsets[] = {
        1,0,1040,536,0,1040,536,0,1040,536,0,1040,536,0,1040,536,
        0,1040,536,0,1040,536,0,1040,536,0,1040,536,0,1040,0,0
    };
    return (m->counter + offsets[rate]) % periods[rate] == 0;
}

static void envelope(RnrMixer15 *m, RnrVoice15 *v, unsigned base) {
    int x = v->level;
    if (v->mode == RELEASE) {
        v->level = x > 8 ? (int16_t)(x - 8) : 0;
        return;
    }
    uint8_t sustain;
    unsigned rate;
    if (m->attack & 128) {
        sustain = m->regs[base + 6];
        if (v->mode == ATTACK) {
            rate = 2 * (m->attack & 15) + 1;
            x += rate == 31 ? 1024 : 32;
        } else {
            x -= ((x - 1) >> 8) + 1;
            rate = v->mode == DECAY ? 16 + ((m->attack >> 3) & 14) : sustain & 31;
        }
    } else {
        sustain = m->regs[base + 7];
        if (sustain & 128) {
            rate = sustain & 31;
            switch (sustain & 96) {
                case 0: x -= 32; break;
                case 32: x -= ((x - 1) >> 8) + 1; break;
                case 64: x += 32; break;
                case 96: x += (uint16_t)v->calculated < 0x600 ? 32 : 8; break;
            }
        } else {
            x = sustain * 16;
            rate = 31;
        }
    }
    if (v->mode == DECAY && (x >> 8) == (sustain >> 5)) v->mode = SUSTAIN;
    v->calculated = (int16_t)x;
    if (x < 0 || x > 0x7ff) {
        x = x < 0 ? 0 : 0x7ff;
        if (v->mode == ATTACK) v->mode = DECAY;
    }
    if (pulse(m, rate)) v->level = (int16_t)x;
}

static inline void fetch_wave(RnrMixer15 *m, const uint8_t *ram, unsigned i) {
    const RnrVoice15 *v = &m->voices[i];
    m->header = ram[v->block];
    m->packed = ram[(uint16_t)(v->block + v->offset)];
}

static void synthesize(RnrMixer15 *m, unsigned i) {
    RnrVoice15 *v = &m->voices[i];
    unsigned bit = 1u << i;
    if (m->modulate & bit)
        m->pitch = (uint16_t)((m->pitch + (((m->sample >> 5) * m->pitch) >> 10)) & 0x7fff);
    if (v->delay) {
        if (v->delay == 5) {
            v->block = m->next;
            v->cursor = m->header = 0;
            v->offset = v->active = 1;
        }
        v->level = v->calculated = 0;
        --v->delay;
        v->position = (v->delay & 3) ? 0x4000 : 0;
        m->pitch = 0;
    }

    int x = 0;
    if (v->level) x = (m->use_noise & bit) ? (int16_t)(m->noise * 2) : interpolate(v);
    m->sample = (int16_t)(((x * v->level) >> 11) & ~1);
    v->amplitude = (uint8_t)(v->level >> 4);
    if ((m->regs[FLAGS] & 128) || (m->header & 3) == 1) {
        v->mode = RELEASE;
        v->level = 0;
    }
    if (!(m->frames & 1)) {
        if (m->key_off & bit) v->mode = RELEASE;
        if (m->key_on & bit) {
            v->delay = 5;
            v->mode = ATTACK;
        }
    }
    if (!v->delay) envelope(m, v, 16 * i);
}

#ifdef RNR_NATIVE_ONLY
/* The score keeps advancing at full level. Only the final output changes,
   so snapshots, effect allocation and rollback hashes stay identical. */
int rnr_score_gain = 100;
static int effects[2];
extern int rnr_effect_channel(unsigned i);
static int16_t output(const RnrMixer15 *m, unsigned c, int mixed) {
    if (rnr_score_gain == 100) return mixed;
    int fx = (effects[c] * (int8_t)m->regs[MAIN_L + 16*c]) >> 7;
    return clip(fx + (mixed - fx) * rnr_score_gain / 100);
}
#endif

static inline void pan(RnrMixer15 *m, unsigned i, unsigned c) {
    int x = (m->sample * (int8_t)m->regs[16 * i + c]) >> 7;
    m->dry[c] = clip(m->dry[c] + x);
#ifdef RNR_NATIVE_ONLY
    if (rnr_score_gain != 100) {
        if (i == 0) effects[c] = 0;
        if (rnr_effect_channel(i)) effects[c] = clip(effects[c] + x);
    }
#endif
    if (m->echo & (1u << i)) m->send[c] = clip(m->send[c] + x);
}

static inline void advance(RnrMixer15 *m, const uint8_t *ram, unsigned i) {
    RnrVoice15 *v = &m->voices[i];
    m->loop = 0;
    if (v->position >= 0x4000 && v->active) decode(m, v, ram, 1u << i);
    unsigned next = (v->position & 0x3fff) + m->pitch;
    v->position = (uint16_t)(next > 0x7fff ? 0x7fff : next);
    pan(m, i, 0);
    m->directory_entry = (uint16_t)((m->directory << 8) + 4 * m->source);
    m->source = m->regs[16 * ((i + 2) & 7) + 4];
}

static inline void begin_voice(RnrMixer15 *m, const uint8_t *ram, unsigned i) {
    /* The previous voice's right gain and this one's pitch are sampled
       together. A mid-frame parameter change can affect only one side. */
    if (i) m->regs[16 * (i - 1) + 9] = m->output;
    pan(m, i, 1);
    m->ends = m->regs[ENDED] | m->loop;
    if (m->voices[i].delay == 5) m->ends &= (uint8_t)~(1u << i);
    unsigned next = (i + 1) & 7;
    m->next = word(ram, (uint16_t)(m->directory_entry + (m->voices[next].delay ? 0 : 2)));
    m->attack = m->regs[16 * next + 5];
    m->pitch = m->regs[16 * next + 2];
}

static inline void high_pitch(RnrMixer15 *m, unsigned i) {
    if (i) m->regs[16 * (i - 1) + 8] = m->level;
    m->output = (uint8_t)((uint16_t)m->sample >> 8);
    m->pitch |= (uint16_t)((m->regs[16 * ((i + 1) & 7) + 3] & 63) << 8);
}

static inline void report(RnrMixer15 *m, unsigned i) {
    m->regs[ENDED] = m->ends;
    m->level = m->voices[i].amplitude;
}

static inline void taps(RnrMixer15 *m, unsigned first, unsigned limit) {
    for (unsigned i = first; i < limit; ++i) {
        int factor = (int8_t)m->regs[16 * i + 15];
        unsigned k = (m->head + i + 1) & 7;
        for (unsigned c = 0; c < 2; ++c)
            m->wet[c] += (m->history[k][c] * factor) >> 6;
    }
}

static inline int16_t stereo(const RnrMixer15 *m, unsigned channel) {
    int dry = (m->dry[channel] * (int8_t)m->regs[MAIN_L + 16 * channel]) >> 7;
    int wet = (m->wet[channel] * (int8_t)m->regs[WET_L + 16 * channel]) >> 7;
    return clip(dry + wet);
}

static inline void write_delay(RnrMixer15 *m, uint8_t *ram, unsigned c) {
    if (m->write_echo) {
        uint16_t x = (uint16_t)m->send[c];
        uint16_t a = (uint16_t)(m->delay_address + 2 * c);
        ram[a] = (uint8_t)x;
        ram[(uint16_t)(a + 1)] = (uint8_t)(x >> 8);
    }
    m->send[c] = 0;
}

static inline void render(RnrMixer15 *m, uint8_t *ram, unsigned first, unsigned limit,
                          RnrMixer15Sink sink, void *context) {
    /* The music channels have three staggered parameter cutoffs apiece.
       Resume at the first pending voice when a command cuts through a pair. */
    for (unsigned i = first / 3; i < 7 && 3 * i < limit; ++i) {
        if (first <= 3 * i) begin_voice(m, ram, i);
        if (first <= 3 * i + 1 && limit > 3 * i + 1) {
            high_pitch(m, i);
            fetch_wave(m, ram, i + 1);
            synthesize(m, i + 1);
        }
        if (limit > 3 * i + 2) {
            report(m, i);
            advance(m, ram, i + 1);
        }
    }
    if (limit <= 21) return;
    if (first <= 21) begin_voice(m, ram, 7);
    /* Echo reads are staggered. Finish voice 7 and prepare the announcer
       stream (voice 0) while the two FIR sums are assembled. */
    if (first <= 22 && limit > 22) {
        high_pitch(m, 7);
        m->head = (m->head + 1) & 7;
        m->delay_address = (uint16_t)((m->delay_page << 8) + m->delay_offset);
        m->history[m->head][0] = (int16_t)word(ram, m->delay_address) >> 1;
        m->wet[0] = m->wet[1] = 0;
        taps(m, 0, 1);
    }
    if (first <= 23 && limit > 23) {
        report(m, 7);
        m->history[m->head][1] = (int16_t)word(ram, (uint16_t)(m->delay_address + 2)) >> 1;
        taps(m, 1, 3);
    }
    if (first <= 24 && limit > 24) {
        m->regs[0x79] = m->output;
        taps(m, 3, 6);
    }
    if (first <= 25 && limit > 25) {
        fetch_wave(m, ram, 0);
        m->regs[0x78] = m->level;
        taps(m, 6, 7);
        int factor = (int8_t)m->regs[0x7f];
        for (unsigned c = 0; c < 2; ++c)
            m->wet[c] = even((int16_t)m->wet[c] + (int16_t)((m->history[m->head][c] * factor) >> 6));
    }
    if (first <= 26 && limit > 26) {
        m->dry[0] = stereo(m, 0);
        for (unsigned c = 0; c < 2; ++c)
            m->send[c] = even(m->send[c] + ((m->wet[c] * (int8_t)m->regs[FEEDBACK]) >> 7));
    }
    if (first <= 27 && limit > 27) {
        m->modulate = m->regs[MODULATE] & 0xfe;
        ++m->frames;
        if (sink) {
            m->ticks = (m->ticks & ~UINT64_C(31)) + 28;
            if (m->regs[FLAGS] & 64) sink(context, 0, 0);
#ifdef RNR_NATIVE_ONLY
            else sink(context, output(m, 0, m->dry[0]), output(m, 1, stereo(m, 1)));
#else
            else sink(context, m->dry[0], stereo(m, 1));
#endif
        }
        m->dry[0] = m->dry[1] = 0;
    }
    if (first <= 28 && limit > 28) {
        m->directory = m->regs[DIRECTORY];
        m->use_noise = m->regs[NOISE];
        m->echo = m->regs[SEND];
        m->write_echo = !(m->regs[FLAGS] & 32);
    }
    if (first <= 29 && limit > 29) {
        if (!(m->frames & 1)) m->pending &= (uint8_t)~m->key_on;
        if (!m->delay_offset) m->delay_bytes = (uint16_t)((m->regs[DELAY_LENGTH] & 15) << 11);
        m->delay_offset += 4;
        if (m->delay_offset >= m->delay_bytes) m->delay_offset = 0;
        write_delay(m, ram, 0);
        m->delay_page = m->regs[DELAY_PAGE];
        m->write_echo = !(m->regs[FLAGS] & 32);
    }
    if (first <= 30 && limit > 30) {
        if (!(m->frames & 1)) {
            m->key_on = m->pending;
            m->key_off = m->regs[OFF];
        }
        m->counter = m->counter ? (uint16_t)(m->counter - 1) : 0x77ff;
        if (pulse(m, m->regs[FLAGS] & 31)) {
            unsigned feedback = (m->noise ^ (m->noise >> 1)) & 1;
            m->noise = (uint16_t)((m->noise >> 1) | (feedback << 14));
        }
        synthesize(m, 0);
        write_delay(m, ram, 1);
    }
    if (limit == 32) advance(m, ram, 0);
}

int rnr_mixer15_until(RnrMixer15 *m, uint8_t *ram, uint64_t ticks,
                      RnrMixer15Sink sink, void *context) {
    if (!ram || !rnr_mixer15_valid(m) || ticks < m->ticks) return 0;
    unsigned first = (unsigned)(m->ticks & 31);
    if (first && ticks > m->ticks) {
        uint64_t count = ticks - m->ticks;
        unsigned limit = count < 32 - first ? first + (unsigned)count : 32;
        uint64_t end = m->ticks + (limit - first);
        render(m, ram, first, limit, sink, context);
        m->ticks = end;
    }
    while (ticks - m->ticks >= 32) {
        uint64_t end = m->ticks + 32;
        render(m, ram, 0, 32, sink, context);
        m->ticks = end;
    }
    if (ticks != m->ticks) {
        render(m, ram, 0, (unsigned)(ticks - m->ticks), sink, context);
        m->ticks = ticks;
    }
    return 1;
}
