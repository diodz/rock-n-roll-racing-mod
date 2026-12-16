#include "rnr_callouts.h"
#include "rnr_library.h"
#include "rnr_pickup.h"
#include "v10_2_audio/dsp/gaussian_table_v10_32.inc"
#include <string.h>

enum {
    WIPEOUT=0, OUCH=1, HOLY_TOLEDO=2, HOT_FURY=3, WRONG_WAY=6, WARP=7,
    WHOA=8, POWER_UP=9, SECOND=10, THIRD=11, FIRST_NAME=13, LAST_NAME=27,
    LAUNCH=28, FIRST=29, HAMMERED=30, LIGHTS=32, TAKES_LEAD=33, SLIPS_BACK=34,
    LAST_LAP=36, ABOUT_TO_BLOW=37, GREEN_FLAG=38, CARNAGE=39,
    STOCK=40, WORDS=STOCK+RNR_CUSTOM_LIMIT, NONE=255,
    FIRE_PRIORITY=2, WRECK_PRIORITY=4, MINOR_TICKS=24, FIRE_DELAY=9,
    DIRECTORY=0x20b49, AUDIO_END=0x4eb2a, PITCH=1149, STEP=4096
};

/* One active library per game worker. There is no mutable audio cursor
   in this table. Each stream includes its final nine-byte BRR block. */
typedef struct { const uint8_t *data; uint16_t samples; } Clip;
static Clip bank[WORDS];

static unsigned offset(const uint8_t *p) {
    return DIRECTORY+p[0]+256u*p[1]+65536u*p[2];
}

static void bind(unsigned id, const uint8_t *data, unsigned bytes) {
    if (data && bytes && !(bytes%9) && bytes/9 <= UINT16_MAX/16-1)
        bank[id] = (Clip){data,(uint16_t)(bytes/9*16)};
}

void rnr_callouts_bind(const JSV10_2Machine *m, const RnrMods *mods) {
    memset(bank,0,sizeof bank);
    const uint8_t *directory = RNR_TABLE(m->rom,DIRECTORY);
    for (unsigned i = 0; i < STOCK; ++i) {
        unsigned start = offset(directory+3*i), end = offset(directory+3*i+3);
        if (start >= DIRECTORY + 3*(STOCK+1) && start < end && end <= AUDIO_END)
            bind(i,RNR_TABLE(m->rom,start),end-start);
    }
    const RnrAssets *a = mods->assets;
    if (a) for (unsigned i = 0; i < RNR_CUSTOM_LIMIT; ++i)
        if (a->custom[i]) bind(STOCK+i,a->custom[i]+RNR_CUSTOM_HEADER,a->voice_size[i]);
}

void rnr_callouts_init(RnrCallouts *v, const JSV10_2Machine *m, const RnrMods *mods) {
    rnr_callouts_bind(m,mods);
    memset(v,0,sizeof *v);
    v->enabled = !m->wram[0x335];
    v->word = v->follow = NONE;
    for (unsigned i = 0; i < 4; ++i) {
        unsigned id = m->wram[0x20c+i];
        v->name[i] = ((id >= FIRST_NAME && id <= LAST_NAME) || (id >= STOCK && id < WORDS))
                     && bank[id].samples ? (uint8_t)id : NONE;
    }
}

static void start(RnrCallouts *v, uint8_t id) {
    v->word = id;
    v->sample = v->phase = 0;
    memset(v->history,0,sizeof v->history);
}

void rnr_callouts_podium(RnrCallouts *v, unsigned car, unsigned rank) {
    static const uint8_t phrase[] = {FIRST,SECOND,THIRD};
    if (!v->enabled || car >= 4 || rank >= 3) return;
    uint8_t name = v->name[car];
    start(v,name == NONE ? phrase[rank] : name);
    v->follow = name == NONE ? NONE : phrase[rank];
}

/* The last crossing changes the race phase before the green-flag queue
   can see it. Announce the best human finisher of this pass once. */
void rnr_callouts_place(RnrCallouts *v, const RnrRace *race, unsigned finish) {
    for (unsigned i = 0; i < race->humans; ++i) {
        if ((finish & (1u << i)) && race->cars[i].place < 3) {
            rnr_callouts_podium(v,i,race->cars[i].place);
            break;
        }
    }
}

/* A name and its phrase always stay together. At most one more call can
   wait behind them. Expire minor events before they become misleading. */
static void offer(RnrCallouts *v, unsigned priority, uint8_t name, uint8_t phrase) {
    int credited = priority == WRECK_PRIORITY && phrase == LIGHTS;
    if (priority < v->priority || (v->cooldown && priority < WRECK_PRIORITY)) return;
    if (priority == v->priority && !(credited && v->pending_phrase == WIPEOUT)) return;
    v->pending_name = name;
    v->pending_phrase = phrase;
    v->priority = (uint8_t)priority;
    /* A knockout can arrive while Larry is still announcing the shot. */
    v->expiry = credited ? 240 : priority >= WRECK_PRIORITY ? 120 : MINOR_TICKS;
}

void rnr_callouts_tick(RnrCallouts *v, const RnrRace *r, const RnrRaceEvents *ev, int legacy) {
    if (!v->enabled || r->paused) return;
    if (v->expiry && !--v->expiry) v->priority = 0;
    if (v->cooldown) --v->cooldown;
    if (r->phase == RACE_GRID) {
        if (v->word == NONE && !v->cooldown) {
            start(v,r->random & 1 ? GREEN_FLAG : CARNAGE);
            v->cooldown = 180;
        }
        return;
    }
    if (r->phase != RACE_GREEN) return;
    /* Drop a waiting firing call even when a wreck has no human owner. */
    if (!legacy && ev->wreck && v->priority == FIRE_PRIORITY) v->priority = v->expiry = 0;
    for (unsigned i = 0; i < r->humans; ++i) {
        const RnrRaceCar *c = &r->cars[i];
        uint8_t name = v->name[i], bit = (uint8_t)(1u << i);
        if (!legacy && (ev->knockout & bit))
            offer(v,WRECK_PRIORITY,name,name == NONE ? WIPEOUT : LIGHTS);
        if ((ev->finish & bit) && c->place < 3)
            offer(v,6,name,c->place == 0 ? FIRST : c->place == 1 ? SECOND : THIRD);
        if ((ev->lap & bit) && c->laps == 1 && !v->last_lap) {
            offer(v,5,NONE,LAST_LAP);
            v->last_lap = 1;
        }
        if (!c->laps) continue;
        if (ev->wreck & bit) offer(v,WRECK_PRIORITY,NONE,WIPEOUT);
        else if (ev->hit & bit) offer(v,3,name,name == NONE ? OUCH : c->hp == 1 ? ABOUT_TO_BLOW : HAMMERED);
        else if (ev->jump & bit) offer(v,3,name,name == NONE ? WHOA : LAUNCH);
        else if (ev->boost & bit) offer(v,3,name,name == NONE ? WHOA : WARP);
        else if ((ev->pickup & bit) && c->pickup != RNR_TILE_MONEY) offer(v,3,name,POWER_UP);
        else if ((ev->fire & bit) && (legacy || !ev->wreck)) {
            /* Historical journals hash the old alternating voice commands. */
            uint8_t phrase = legacy && !(r->tick & 1) ? LIGHTS : HOT_FURY;
            offer(v,FIRE_PRIORITY,name,name == NONE ? HOLY_TOLEDO : phrase);
        }
        if (c->wrong_way && !(v->wrong & bit)) offer(v,3,name,WRONG_WAY);
        if (c->wrong_way) v->wrong |= bit;
        else v->wrong &= (uint8_t)~bit;
        if (c->rank != v->rank[i] && name != NONE && !r->finished) {
            if (!c->rank) offer(v,1,name,TAKES_LEAD);
            if (c->rank == 3) offer(v,1,name,SLIPS_BACK);
        }
        v->rank[i] = c->rank;
    }
    /* Allow three simulation updates for a close hit to supersede the shot.
       The existing queue timer also survives a mid-shot save or rollback. */
    if (!legacy && v->priority == FIRE_PRIORITY && v->expiry > MINOR_TICKS-FIRE_DELAY) return;
    if (v->priority && v->word == NONE) {
        uint8_t name = v->pending_name;
        start(v,name == NONE ? v->pending_phrase : name);
        v->follow = name == NONE ? NONE : v->pending_phrase;
        v->cooldown = v->priority >= WRECK_PRIORITY ? 90 : 180;
        v->priority = v->expiry = 0;
    }
}

static int16_t clamp16(int n) {
    return (int16_t)(n < -32768 ? -32768 : n > 32767 ? 32767 : n);
}

/* Decode one source sample at the measured announcer pitch. The previous
   two samples are half amplitude in the predictor. Saturate before doubling
   and wrapping, just as in the BRR previews and the music DSP. */
static int16_t decode(const uint8_t *data, unsigned sample, int a, int b) {
    const uint8_t *block = data + 9*(sample/16);
    unsigned header = block[0], shift = header >> 4;
    int packed = block[1+(sample%16)/2];
    int n = sample & 1 ? packed & 15 : packed >> 4;
    if (n >= 8) n -= 16;
    int s = shift < 13 ? (n * (1 << shift)) >> 1 : n < 0 ? -2048 : 0;
    switch ((header >> 2) & 3) {
    case 1: s += a + (-a >> 4); break;
    case 2: s += 2*a + (-3*a >> 5) - b + (b >> 4); break;
    case 3: s += 2*a + (-13*a >> 6) - b + (3*b >> 4); break;
    }
    return (int16_t)(2*clamp16(s));
}

static int voice(RnrCallouts *v) {
    const Clip clip = bank[v->word];
    int16_t *s = v->history;
    unsigned off = (v->phase >> 4) & 255;
    const int16_t *g = js_v10_32_gaussian_table;
    int out = (g[255-off]*s[0] >> 11) + (g[511-off]*s[1] >> 11) + (g[256+off]*s[2] >> 11);
    out = (int16_t)out + (g[off]*s[3] >> 11);
    v->phase += PITCH;
    if (v->phase >= STEP) {
        v->phase -= STEP;
        s[0] = s[1];
        s[1] = s[2];
        s[2] = s[3];
        s[3] = v->sample < clip.samples ? decode(clip.data,v->sample,s[2]/2,s[1]/2) : 0;
        if (++v->sample >= clip.samples + 4u) {
            start(v,v->follow);
            v->follow = NONE;
        }
    }
    return clamp16(out) & ~1;
}

void rnr_callouts_mix(RnrCallouts *v, int16_t *left, int16_t *right) {
    if (!v->enabled) return;
    /* Ease music down by up to a quarter under the centered voice and
       let it recover over 32 ms. Preserve both channels between calls. */
    int speech = 0;
    if (v->word < WORDS) {
        speech = voice(v)*5/8;
        v->duck = v->duck < 1020 ? (uint16_t)(v->duck+4) : 1024;
    } else if (v->duck) --v->duck;
    else return;
    int level = 4096 - v->duck;
    *left = clamp16(*left*level/4096 + speech);
    *right = clamp16(*right*level/4096 + speech);
}
