/* Browser audio. The score and mixer run on the same integer clock, and
   every frame (including replay) takes the same path to the game's sink.
   Only the active song and the pointer-free player state travel with a
   checkpoint. The bank bytes stay in this worker's verified library. */
#include "rnr_audio.h"
#include "rnr_library.h"
#include "rnr_score15.h"
#include "v10_2_audio/sc_audio_clock_profile.h"
#include <string.h>

enum { FIRST_SONG = 3, BANKS = 8, SONG = 0x2000, SONG_SIZE = 0x1800 };
typedef struct {
    const uint8_t *data;
    unsigned address, length;
} Bank;

typedef struct {
    uint64_t master;
    uint32_t version, song;
    RnrScore15 score;
} Audio15;

_Static_assert(sizeof(Audio15) <= 4096, "Keep native audio checkpoints small");
static Audio15 player;
#ifdef RNR_NATIVE_ONLY
extern int rnr_score_gain;
int rnr_effect_channel(unsigned i) { return player.score.voice[i].slot != 255; }
#else
enum { rnr_score_gain = 100 };
#endif
static Bank banks[BANKS];
static uint8_t ram[65536];
static JSV10_2Apu *owner;
static JSV10_2AudioSink sink;
static void *sink_context;

/* Rewind may request the same music tick again, even if the player steers
   differently. Compare the complete pre-mix state AFTER command writes.
   A hit still runs the live game sink, including all current commentary.
   Entries never enter a save, state hash, or network message. */
enum { FRAME_CLOCKS = 357366, HISTORY = 16, PAIRS = 534 };
typedef struct {
    Audio15 before, after;
    unsigned count;
    int gain;
    int16_t pcm[PAIRS][2];
} MixFrame;
static MixFrame history[HISTORY];

static void record_pair(void *context, int16_t left, int16_t right) {
    MixFrame *entry = context;
    if (entry->count < PAIRS) {
        entry->pcm[entry->count][0] = left;
        entry->pcm[entry->count][1] = right;
    }
    ++entry->count;
    if (sink) sink(sink_context, left, right);
}

static int render_frame(uint64_t clock, uint64_t ticks) {
    MixFrame *entry = history + (clock / FRAME_CLOCKS) % HISTORY;
    if (entry->gain == rnr_score_gain && entry->after.master == clock && entry->count && entry->count <= PAIRS &&
        !memcmp(&entry->before, &player, sizeof player)) {
        memcpy(&player, &entry->after, sizeof player);
        if (sink) for (unsigned i = 0; i < entry->count; ++i)
            sink(sink_context, entry->pcm[i][0], entry->pcm[i][1]);
        return 1;
    }
    entry->after.master = 0;
    entry->count = 0;
    entry->gain = rnr_score_gain;
    memcpy(&entry->before, &player, sizeof player);
    if (!rnr_score15_until(&player.score, ram, ticks, record_pair, entry)) return 0;
    player.master = clock;
    memcpy(&entry->after, &player, sizeof player);
    return 1;
}

static unsigned word(const uint8_t *p) {
    return p[0] | (unsigned)p[1] << 8;
}

/* Bind at power-on. A newly opened worker can restore a race without
   ever running the opening sequence or its four initial uploads. */
int rnr_audio_bind(const uint8_t *store) {
    unsigned start = rnr_library_at(0x10000);
    unsigned end = rnr_library_at(0x20b48) + 1;
    if (!owner || !store || !start || end > RNR_LIBRARY_SIZE || end != start + 0x10b49)
        return 0;
    Bank found[BANKS];
    for (unsigned i = 0; i < BANKS; ++i) {
        if (end - start < 6) return 0;
        const uint8_t *p = store + start;
        unsigned size = word(p), address = word(p + 2);
        start += 6;
        if (!size || size > end - start ||
            (i == 0 && (address != 0x400 || size != 0xfc0)) ||
            (i == 1 && (address != 0x3800 || size != 0xc310)) ||
            (i == 2 && (address != 0x1400 || size != 0x451)) ||
            (i >= FIRST_SONG && (address != SONG || size > SONG_SIZE || word(p + 4) != 0x400)))
            return 0;
        found[i] = (Bank){p + 6, address, size};
        start += size;
    }
    if (start != end) return 0;
    memcpy(banks, found, sizeof banks);
    memset(history, 0, sizeof history);
    memset(ram, 0, sizeof ram);
    /* Only initialization and pitch tables are needed from the first bank. */
    memcpy(ram + 0x1257, banks[0].data + (0x1257 - 0x400), 0x1375 - 0x1257);
    for (unsigned i = 1; i < FIRST_SONG; ++i)
        memcpy(ram + banks[i].address, banks[i].data, banks[i].length);
    return 1;
}

static void select_song(unsigned id) {
    if (id == player.song) return;
    memset(ram + SONG, 0, SONG_SIZE);
    if (id) memcpy(ram + SONG, banks[id].data, banks[id].length);
    player.song = id;
}

#if defined(__EMSCRIPTEN__) && defined(RNR_NATIVE_ONLY)
#include <emscripten/emscripten.h>
EMSCRIPTEN_KEEPALIVE void rnr_music_volume(unsigned gain) {
    rnr_score_gain = gain > 100 ? 100 : (int)gain;
}

/* Called only inside a dedicated music worker with its own verified
   banks. A zero bank continues the score, including its native loops. */
enum { CHUNK = 32040 };
static int16_t track[CHUNK * 2];
static void pair(void *context, int16_t l, int16_t r) {
    unsigned *n = context;
    if (*n < CHUNK * 2) {
        track[(*n)++] = l;
        track[(*n)++] = r;
    }
}
EMSCRIPTEN_KEEPALIVE const int16_t *rnr_song_chunk(unsigned id) {
    RnrScore15 *s = &player.score;
    if (id) {
        if (id < FIRST_SONG || id >= BANKS || !banks[id].data) return NULL;
        select_song(id);
        rnr_score15_reset(s, 0);
        if (!rnr_score15_until(s,ram,32000,NULL,NULL)) return NULL;
        rnr_score15_write(s,2,0x80);
        if (!rnr_score15_until(s,ram,65000,NULL,NULL)) return NULL;
        rnr_score15_write(s,3,2);
        rnr_score15_write(s,2,0x41);
    }
    unsigned n = 0;
    return rnr_score15_until(s,ram,s->mixer.ticks + 32*CHUNK,pair,&n) && n == 2*CHUNK ? track : NULL;
}
#endif

int rnr_audio_install(const uint8_t *data, unsigned address, unsigned length, int start) {
    if (!owner || !data) return 0;
    for (unsigned i = 0; i < BANKS; ++i) {
        if (data != banks[i].data) continue;
        if (address != banks[i].address || length != banks[i].length) return 0;
        if (i < FIRST_SONG) return !start;
        if (start) rnr_score15_reset(&player.score, sc_audio_clock_closed_form(player.master, 0));
        else if (!player.song) return 0;
        select_song(i);
        return 1;
    }
    return 0;
}

static void update_status(void) {
    const RnrMixer15 *m = &player.score.mixer;
    owner->last_master_clock = player.master;
    owner->clock_remainder = sc_audio_clock_remainder(player.master);
    owner->smp_cycles = m->ticks;
    owner->pcm_known_frames = owner->pcm_frames = m->frames;
    owner->sdsp_brr_steps = m->groups;
}

int js_v10_2_apu_power_on(JSV10_2Apu *apu) {
    if (!apu || (owner && owner != apu)) return 0;
    owner = apu;
    memset(apu, 0, sizeof *apu);
    apu->acquired = 1;
    apu->clock_ratio_numerator = SC_AUDIO_CLOCK_RATIO_NUMERATOR;
    apu->clock_ratio_denominator = SC_AUDIO_CLOCK_RATIO_DENOMINATOR;
    memset(&player, 0, sizeof player);
    player.version = 15;
    rnr_score15_reset(&player.score, 0);
    return 1;
}

int js_v10_2_apu_reset(JSV10_2Apu *apu) {
    if (!owner || owner != apu) return 0;
    select_song(0);
    return js_v10_2_apu_power_on(apu);
}

void js_v10_2_apu_shutdown(JSV10_2Apu *apu) {
    if (!owner || owner != apu) return;
    memset(apu, 0, sizeof *apu);
    memset(banks, 0, sizeof banks);
    memset(history, 0, sizeof history);
    memset(ram, 0, sizeof ram);
    owner = NULL;
    sink = NULL;
    sink_context = NULL;
}

void js_v10_2_apu_set_sink(JSV10_2AudioSink output, void *context) {
    sink = output;
    sink_context = context;
}

JSV10_2ApuResult rnr_audio_sync(JSV10_2Apu *apu, uint64_t clock) {
    if (!owner || owner != apu || apu->failed || player.master > clock)
        return JSV10_2_APU_PROTOCOL_ERROR;
    uint64_t ticks = sc_audio_clock_closed_form(clock, 0);
    RnrScore15 *s = &player.score;
    int ok;
    if (player.song && clock - player.master == FRAME_CLOCKS) {
        ok = render_frame(clock, ticks);
    } else if (player.song) {
        ok = rnr_score15_until(s, ram, ticks, sink, sink_context);
    } else {
        /* The very first sync precedes the opening scene's song selection. */
        ok = rnr_mixer15_until(&s->mixer, ram, ticks, sink, sink_context);
        s->at = ticks;
    }
    if (!ok) {
        apu->failed = 1;
        return JSV10_2_APU_PROTOCOL_ERROR;
    }
    player.master = clock;
    update_status();
    return JSV10_2_APU_OK;
}

JSV10_2ApuResult rnr_audio_read(JSV10_2Apu *apu, uint8_t port, uint8_t *value) {
    if (!owner || owner != apu || !value || port > 3) return JSV10_2_APU_PROTOCOL_ERROR;
    *value = rnr_score15_read(&player.score, port);
    return JSV10_2_APU_OK;
}

JSV10_2ApuResult rnr_audio_write(JSV10_2Apu *apu, uint8_t port, uint8_t value) {
    if (!owner || owner != apu || port > 3) return JSV10_2_APU_PROTOCOL_ERROR;
    rnr_score15_write(&player.score, port, value);
    return JSV10_2_APU_OK;
}

size_t js_v10_2_apu_snapshot_size(void) { return sizeof player; }

int rnr_audio_save(void *data, size_t capacity) {
    if (!owner || owner->failed || !data || capacity < sizeof player) return 0;
    memcpy(data, &player, sizeof player);
    return 1;
}

int js_v10_2_apu_snapshot_save(const JSV10_2Apu *apu, void *data, size_t capacity) {
    return apu == owner && rnr_audio_save(data, capacity);
}

int rnr_audio_restore(const void *data, size_t size, uint64_t clock) {
    Audio15 copy;
    if (!owner || !banks[0].data || !data || size != sizeof copy) return 0;
    memcpy(&copy, data, size);
    const RnrMixer15 *m = &copy.score.mixer;
    /* No echo or streaming writes in native games. Reject a checkpoint
       that would make the private sample bank mutable on replay. */
    if (copy.version != 15 || copy.master != clock ||
        (copy.song && (copy.song < FIRST_SONG || copy.song >= BANKS)) ||
        m->ticks != sc_audio_clock_closed_form(clock, 0) ||
        !rnr_score15_valid(&copy.score) || m->write_echo || !(m->regs[0x6c] & 32))
        return 0;
    for (unsigned i = copy.score.next; i < copy.score.count; ++i) {
        const RnrWrite15 *w = copy.score.writes + i;
        if (w->reg == 0x6c && !(w->value & 32)) return 0;
    }
    select_song(copy.song);
    memcpy(&player, &copy, sizeof player);
    owner->failed = 0;
    update_status();
    return 1;
}

int js_v10_2_apu_snapshot_load(JSV10_2Apu *apu, const void *data, size_t size,
                              char *error, size_t capacity) {
    /* The title loader has already installed its matching machine prefix. */
    if (apu && owner == apu && rnr_audio_restore(data, size, apu->last_master_clock))
        return 1;
    if (error && capacity) {
        static const char message[] = "Invalid native audio checkpoint.";
        size_t n = capacity < sizeof message ? capacity : sizeof message;
        memcpy(error, message, n);
        error[n - 1] = 0;
    }
    return 0;
}
