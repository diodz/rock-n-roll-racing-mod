#include "rnr_callouts.h"
#include "rnr_library.h"
#include "rnr_pickup.h"
#include "rnr_podium.h"
#include "v10_2_audio/dsp/gaussian_table_v10_32.inc"
#ifdef __EMSCRIPTEN__
#include <emscripten/emscripten.h>
#endif
#include <stddef.h>
#include <string.h>

enum {
    WIPEOUT=0, OUCH=1, HOLY_TOLEDO=2, HOT_FURY=3, LOST=4, DOMINANT=5, WRONG_WAY=6, WARP=7,
    WHOA=8, POWER_UP=9, SECOND=10, THIRD=11, FOURTH=12, FIRST_NAME=13, LAST_NAME=27,
    LAUNCH=28, FIRST=29, HAMMERED=30, MINES=31, LIGHTS=32, TAKES_LEAD=33, SLIPS_BACK=34,
    SPINOUT=35, LAST_LAP=36, ABOUT_TO_BLOW=37, GREEN_FLAG=38, CARNAGE=39,
    STOCK=40, COMEBACK=48, WORDS=STOCK+RNR_CUSTOM_LIMIT+1, NONE=255,
    FIRE_PRIORITY=2, WRECK_PRIORITY=4, MINOR_TICKS=24, FIRE_DELAY=9,
    DIRECTORY=0x20b49, AUDIO_END=0x4eb2a, PITCH=1149, STEP=4096,
    GUN_SAMPLES=3200, FUSE_SAMPLES=240
};

/* One active library per game worker. There is no mutable audio cursor
   in this table. Each stream includes its final nine-byte BRR block. */
typedef struct { const uint8_t *data; uint16_t samples; } Clip;
static Clip bank[WORDS];

/* The grid and BRR commands use consecutive numbers starting at 40.
   The native mixer's word 48 is already in saved Comeback Spin frames.
   Keep that index stable and skip it when binding or looking up names. */
static unsigned name_word(unsigned command) {
    return command + (command >= COMEBACK);
}

#ifdef __EMSCRIPTEN__
/* The announcer cursor is part of each saved frame. Keep the first
   wheel release's timing when replaying its input journals. */
static int name_only;
EMSCRIPTEN_KEEPALIVE void rnr_legacy_spin_voice(int value) { name_only = !!value; }
#endif

#ifdef RNR_COMEBACK_CLIP
/* One recording of "Comeback spin for ...". Truncate before "for" if
   this driver's custom slot has no spoken name. */
static const uint8_t comeback[] = {
#embed "../../content/comeback-spin.brr"
};
/* The first pair is the BRR block count for the standalone call. The
   longest allowed name takes another 0.81 s before the 2.7 s payout. */
_Static_assert(sizeof comeback > 2 && (sizeof comeback-2)%9 == 0 &&
               (sizeof comeback-2)/9 <= 1020, "Check Comeback Spin phrase length");
#endif

/* Synthesize a 100 ms report at 32 kHz. A falling thump under the crack
   and a second, brighter bolt click distinguish this from the blaster.
   Only the cursor rolls back. Never advance a gameplay random stream. */
enum { ROAR_SAMPLES=16384 };
static int16_t report[GUN_SAMPLES], roar[ROAR_SAMPLES];
static void build_report(void) {
    static int ready;
    if (ready) return;
    uint32_t noise = 0x5914c6a3u;
    int phase = 0, low = 0;
    for (int t = 0; t < GUN_SAMPLES; ++t) {
        noise = noise*1664525u+1013904223u;
        int white = (int)(noise >> 16)-32768;
        low += (white-low)/4;
        phase = (phase + 188 + (t < 600 ? (600-t)*3/4 : 0)) & 65535;
        int body = phase < 32768 ? phase-16384 : 49152-phase;
        int envelope = GUN_SAMPLES-t;
        int sound = (low+body/2)*envelope/GUN_SAMPLES*envelope/GUN_SAMPLES;
        if (t < 400) sound += white*(400-t)/1200;
        if (t >= 1250 && t < 1570) sound += (white-low)*(1570-t)/2200;
        report[t] = (int16_t)(sound/2);
    }
    /* Filtered rush with a slowly varying low end and a short crossfade
       across the loop. Keep a single voice for simultaneous nozzles. */
    int bass=0;
    for (int t=0; t<ROAR_SAMPLES+256; ++t) {
        noise=noise*1664525u+1013904223u;
        int white=(int)(noise>>16)-32768;
        low+=(white-low)/5;
        bass+=(low-bass)/22;
        int value=low/5+bass/2+white/32;
        int k=t%ROAR_SAMPLES;
        if (t>=ROAR_SAMPLES) value=(value*(256-k)+roar[k]*k)/256;
        roar[k]=(int16_t)value;
    }
    ready = 1;
}

static unsigned offset(const uint8_t *p) {
    return DIRECTORY+p[0]+256u*p[1]+65536u*p[2];
}

static void bind(unsigned id, const uint8_t *data, unsigned bytes) {
    if (data && bytes && !(bytes%9) && bytes/9 <= UINT16_MAX/16-1)
        bank[id] = (Clip){data,(uint16_t)(bytes/9*16)};
}

void rnr_callouts_bind(const JSV10_2Machine *m, const RnrMods *mods) {
    build_report();
    memset(bank,0,sizeof bank);
    const uint8_t *directory = RNR_TABLE(m->rom,DIRECTORY);
    for (unsigned i = 0; i < STOCK; ++i) {
        unsigned start = offset(directory+3*i), end = offset(directory+3*i+3);
        if (start >= DIRECTORY + 3*(STOCK+1) && start < end && end <= AUDIO_END)
            bind(i,RNR_TABLE(m->rom,start),end-start);
    }
    const RnrAssets *a = mods->assets;
    if (a) for (unsigned i = 0; i < RNR_CUSTOM_LIMIT; ++i)
        if (a->custom[i]) bind(name_word(STOCK+i),a->custom[i]+RNR_CUSTOM_HEADER,a->voice_size[i]);
#ifdef RNR_COMEBACK_CLIP
    bind(COMEBACK,comeback+2,sizeof comeback-2);
#endif
}

void rnr_callouts_init(RnrCallouts *v, const JSV10_2Machine *m, const RnrMods *mods) {
    rnr_callouts_bind(m,mods);
    memset(v,0,sizeof *v);
    v->enabled = !m->wram[0x335];
    v->word = v->follow = NONE;
    for (unsigned i = 0; i < 4; ++i) {
        unsigned command = m->wram[0x20c+i];
        unsigned id = name_word(command);
        v->name[i] = ((id >= FIRST_NAME && id <= LAST_NAME) || (id >= STOCK && id < WORDS))
                     && bank[id].samples ? (uint8_t)id : NONE;
    }
}

static void start(RnrCallouts *v, uint8_t id) {
    v->word = id;
    v->sample = v->phase = 0;
    memset(v->history,0,sizeof v->history);
}

/* Use the finished grid's voice IDs, even when a garage turn has
   temporarily put P3 or P4's inventory in P2's slot. Re-arm the mixer
   for the reaction since the name has already finished by then. */
void rnr_callouts_wheel(RnrCallouts *v, const JSV10_2Machine *m, const RnrMods *mods,
                        unsigned player, int awarded) {
    rnr_callouts_init(v,m,mods);
    if (!v->enabled || player >= 4) return;
    if (awarded) {
        start(v,WHOA);
        return;
    }
    uint8_t name = v->name[player];
#ifdef RNR_COMEBACK_CLIP
    if (!name_only) {
        start(v,COMEBACK);
        v->follow = name;
        return;
    }
#endif
    start(v,name);
}

void rnr_callouts_podium(RnrCallouts *v, unsigned car, unsigned rank) {
    static const uint8_t phrase[] = {FIRST,SECOND,THIRD,FOURTH};
    if (!v->enabled || car >= 4 || rank >= 4) return;
    uint8_t name = v->name[car];
    start(v,name == NONE ? phrase[rank] : name);
    v->follow = name == NONE ? NONE : phrase[rank];
}

/* The first three names start with their awards. The fourth has no
   card and waits for the last slide and the preceding phrase ($81:FDDB).
   Long custom names must not cut off an earlier result. */
void rnr_callouts_awards(RnrCallouts *v, const uint8_t places[4], unsigned frame, int historical) {
    if (!v->enabled) return;
    unsigned rank = v->next_award;
    if (historical) {
        for (rank = 0; rank < 3; ++rank)
            if (frame == rnr_podium_start(rank)) break;
        if (rank == 3) return;
    } else {
        if (rank >= 4 || frame < rnr_podium_start(rank) || v->word != NONE) return;
        ++v->next_award;
    }
    for (unsigned i = 0; i < 4; ++i)
        if (places[i] == rank) rnr_callouts_podium(v,i,rank);
}

/* Historical input journals hash the old decoder and queue, including
   their premature placement calls. Keep both the early and 12A queues for migrated careers. */
static void replay_place(RnrCallouts *v, const RnrRace *race, unsigned finish) {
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
    if (priority <= v->priority || (v->cooldown && priority < WRECK_PRIORITY)) return;
    v->pending_name = name;
    v->pending_phrase = phrase;
    v->priority = (uint8_t)priority;
    v->expiry = priority >= WRECK_PRIORITY ? 120 : MINOR_TICKS;
}

void rnr_callouts_replay(RnrCallouts *v, const RnrRace *r, const RnrRaceEvents *ev, int refined, int legacy) {
    if (refined && r->phase == RACE_FINISH && ev->finish) {
        replay_place(v,r,ev->finish);
        return;
    }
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

/* These are the cartridge's own initialized counters. Reuse their slots
   so a local save, an input replay and a fast rewind all agree. */
_Static_assert(offsetof(RnrRaceSpeech,intro) == 32 && sizeof(RnrRaceSpeech) == 34,
               "Race speech must match the little-endian machine layout");

void rnr_speech_read(RnrRaceSpeech *s, const uint8_t *ram) {
    memcpy(s,ram+0x216,offsetof(RnrRaceSpeech,intro));
    s->intro = ram[0x1aed];
    s->wreck = ram[0x1aee];
}

void rnr_speech_write(uint8_t *ram, const RnrRaceSpeech *s) {
    memcpy(ram+0x216,s,offsetof(RnrRaceSpeech,intro));
    ram[0x1aed] = s->intro;
    ram[0x1aee] = s->wreck;
}

/* The cartridge spends a cue's cooldown even if the voice is busy or
   the car is outside the player view. Never backlog stale race events. */
static int ready(uint16_t *timer, unsigned delay) {
    if (*timer) return 0;
    *timer = (uint16_t)delay;
    return 1;
}

static void say(RnrCallouts *v, uint8_t name, uint8_t phrase) {
    if (!v->enabled || v->word != NONE) return;
    start(v,name == NONE ? phrase : name);
    v->follow = name == NONE ? NONE : phrase;
}

static void positions(RnrCallouts *v, RnrRaceSpeech *s, const RnrRace *r) {
    unsigned count[4] = {0};
    for (unsigned i = 0; i < 4; ++i) {
        unsigned rank = r->cars[i].rank;
        if (rank < 4) ++count[rank];
        if (rank != 0) s->first_time[i] = 0;
        else if (s->first_time[i] < 254) ++s->first_time[i];
        if (rank != 3) s->last_time[i] = 0;
        else if (s->last_time[i] < 254) ++s->last_time[i];
    }
    /* $92:FC30 checks the cars in slot order, with at most one rank
       call per update. Both sustained calls check for a sole leader. */
    int called = 0;
    for (unsigned i = 0; i < 4; ++i) {
        const RnrRaceCar *c = r->cars+i;
        int changed = c->rank != v->rank[i];
        v->rank[i] = c->rank;
        if (called || !c->laps) continue;
        uint8_t phrase;
        if (s->first_time[i] == 254 && count[0] == 1 && ready(&s->dominant,800)) phrase = DOMINANT;
        else if (s->last_time[i] == 254 && count[0] == 1 && ready(&s->lost,800)) phrase = LOST;
        else if (changed && !c->rank && count[0] == 1 && ready(&s->lead,200)) phrase = TAKES_LEAD;
        else if (changed && c->rank == 3 && count[3] == 1 && ready(&s->last,200)) phrase = SLIPS_BACK;
        else continue;
        say(v,v->name[i],phrase);
        called = 1;
    }
}

static int danger(const RnrRace *r, const RnrGrid *g, unsigned i) {
    if (i >= 4 || r->phase != RACE_GREEN) return 0;
    const RnrRaceCar *c = r->cars+i;
    return c->laps && c->hp && c->hp <= 3 && c->hp < g->cars[i].hp &&
           !c->wreck && !c->fall && !c->returning;
}

static void racing(RnrCallouts *v, RnrRaceSpeech *s, const RnrRace *r, const RnrGrid *g,
                   const RnrRaceEvents *ev, unsigned frame) {
    static const uint8_t exclaim[] = {WIPEOUT,OUCH,HOLY_TOLEDO,WHOA};
    /* The bonus owner wins a simultaneous victim reaction. A CPU
       finishing a CPU has no named attack call ($92:FB9F). */
    for (unsigned i = 0; i < r->humans; ++i)
        if (ev->knockout & (1u << i)) say(v,v->name[i],v->name[i] == NONE ? WIPEOUT : LIGHTS);
    for (unsigned i = 0; i < 4; ++i) {
        unsigned bit = 1u << i;
        if (i < r->humans) {
            if (ev->hammered & bit) say(v,v->name[i],HAMMERED);
            if (ev->mine & bit) say(v,v->name[i],MINES);
        }
        if (ev->wreck & bit) {
            s->wreck = (s->wreck+1)&3;
            if (i < r->humans) say(v,NONE,exclaim[s->wreck]);
        }
    }
    for (unsigned i = 0; i < 4; ++i) {
        const RnrRaceCar *c = r->cars+i;
        if (c->laps && (c->height >> 8) >= c->road.height + 48 && ready(&s->launch,600)
            && i < r->humans) say(v,v->name[i],LAUNCH);
    }
    if (ev->ignite && ready(&s->fury,200)) say(v,NONE,WHOA);
    positions(v,s,r);
    /* $92:FD0C runs BEFORE this update's shots. At the four-update
       firing interval the counter peaks at 5, 6, 7 and the next poll
       sees 6. Rear gear shares the sound effect but never adds heat. */
    for (unsigned i = 0; i < 4; ++i) {
        unsigned bit = 1u << i;
        if (s->shots[i]) --s->shots[i];
        if (s->shots[i] >= 6 && ready(&s->fury,200)) say(v,v->name[i],HOT_FURY);
        /* Start with the same heat as a stock shot. Repeats arrive a tick
           faster, so add four and cap at the burst threshold. Two quick
           taps stay silent and a full belt cannot leave stale heat. */
        if (ev->minigun & bit) {
            unsigned heat = s->shots[i] ? s->shots[i]+4 : 5;
            s->shots[i] = (uint8_t)(heat < 7 ? heat : 7);
        } else if (ev->forward & bit) s->shots[i] += 5;
    }
    for (unsigned i = 0; i < 4; ++i)
        if ((ev->reverse_gate & (1u << i)) && r->cars[i].hp && ready(&s->wrong,200))
            say(v,v->name[i],WRONG_WAY);
    for (unsigned i = 0; i < 4; ++i) {
        unsigned bit = 1u << i;
        const RnrRaceCar *c = r->cars+i;
        if ((ev->lap & bit) && i < r->humans && c->laps == 1) say(v,NONE,LAST_LAP);
        if ((ev->smoke & bit) && danger(r,g,i) && ready(&s->damage,600) && v->word == NONE) {
            v->warning_car = (uint8_t)i;
            say(v,v->name[i],ABOUT_TO_BLOW);
        }
        if ((ev->spin & bit) && ready(&s->spin,600) && i < r->humans) say(v,NONE,SPINOUT);
        if ((ev->warp & bit) && ready(&s->warp,100) && i < r->humans) say(v,v->name[i],WARP);
    }
    if (!(frame & 7)) for (int i = (int)r->humans-1; i >= 0; --i) {
        unsigned laps = r->cars[i].laps;
        if ((ev->lap & (1u << i)) && (laps == 2 || laps == 3)) say(v,v->name[i],POWER_UP);
    }
}

void rnr_callouts_tick(RnrCallouts *v, const RnrRace *r, const RnrGrid *g,
                       const RnrRaceEvents *ev, uint8_t *ram) {
    /* An old mid-race snapshot can contain a queued or playing finish
       or single-shot line. Discard that queue on the first live frame. */
    if (v->rules != 2) {
        v->rules = 2;
        v->priority = v->expiry = 0;
        v->gun_samples = 0;
        v->spray_low = v->spray_high = 0;
        if (v->word != NONE) start(v,NONE);
        v->follow = NONE;
        for (unsigned i = 0; i < 4; ++i) v->rank[i] = r->cars[i].rank;
        /* The native grid can also be built without running $80:88D7. */
        RnrRaceSpeech initial = {.lead=119,.last=119,.intro=ram[0x1aed],.wreck=ram[0x1aee]};
        rnr_speech_write(ram,&initial);
    }
    int spray=0;
    if (!ram[0x333] && !r->paused && r->phase<RACE_FINISH)
        for (unsigned i=0; i<4; ++i) spray |= r->cars[i].flaming;
    if (spray) v->spray_high |= 128;
    else v->spray_low=v->spray_high=0;
    /* A repair can land halfway through a name. Check the original seat
       before mixing this frame, even if another car is now smoking. */
    if (v->follow == ABOUT_TO_BLOW && !danger(r,g,v->warning_car)) v->follow = NONE;
    if (r->paused || r->tick % 3 || r->phase >= RACE_FINISH) return;
    /* One report per simultaneous volley, independently of Larry's mute. */
    if (!ram[0x333]) {
        if (ev->minigun) v->gun_samples = GUN_SAMPLES;
        if (ev->fuse) v->fuse_samples = FUSE_SAMPLES;
    }
    RnrRaceSpeech s;
    rnr_speech_read(&s,ram);
    uint16_t *timers[] = {&s.damage,&s.spin,&s.launch,&s.warp,&s.fury,
                          &s.wrong,&s.lead,&s.last,&s.dominant,&s.lost};
    for (unsigned i = 0; i < sizeof timers/sizeof *timers; ++i)
        if (*timers[i]) --*timers[i];
    if (r->phase == RACE_GRID) {
        if (r->countdown == 40) {
            s.intro ^= 1;
            say(v,NONE,s.intro ? CARNAGE : GREEN_FLAG);
        }
        positions(v,&s,r);
    } else {
        racing(v,&s,r,g,ev,ram[0xf0e] ? 1 : ram[0x127e]+r->tick);
    }
    rnr_speech_write(ram,&s);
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
    Clip clip = bank[v->word];
#ifdef RNR_COMEBACK_CLIP
    if (v->word == COMEBACK && v->follow == NONE) {
        unsigned short_samples = (comeback[0]+256u*comeback[1])*16u;
        if (short_samples && short_samples < clip.samples) clip.samples = short_samples;
    }
#endif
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
    if (v->rules == 2 && (v->spray_high & 128)) {
        unsigned k=((v->spray_high<<8)|v->spray_low)%ROAR_SAMPLES;
        *left=clamp16(*left+roar[k]);
        *right=clamp16(*right+roar[k]);
        k=(k+1)%ROAR_SAMPLES;
        v->spray_low=(uint8_t)k;
        v->spray_high=(uint8_t)(128|(k>>8));
    }
    if (v->rules == 2 && v->gun_samples && v->gun_samples <= GUN_SAMPLES) {
        int shot = report[GUN_SAMPLES-v->gun_samples--];
        *left = clamp16(*left+shot);
        *right = clamp16(*right+shot);
    }
    /* Short, bright metallic tick at 32 kHz. Independent of the gun and
       commentary, with a single byte of playback state in the rewind slot. */
    if (v->rules == 2 && v->fuse_samples && v->fuse_samples <= FUSE_SAMPLES) {
        int t = FUSE_SAMPLES - v->fuse_samples--;
        int wave = (t*16) % 240;
        int click = (wave < 120 ? wave-60 : 180-wave)*(FUSE_SAMPLES-t)/2;
        *left = clamp16(*left+click);
        *right = clamp16(*right+click);
    }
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
