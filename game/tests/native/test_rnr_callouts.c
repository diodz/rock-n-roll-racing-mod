#include "rnr_callouts.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define CHECK(cond) do { if (!(cond)) { \
    fprintf(stderr,"callouts line %d: %s\n",__LINE__,#cond); exit(EXIT_FAILURE); \
} } while (0)

/* A synthetic directory with two BRR blocks per call and a separate short
   P4 recording. No game data, emulator or sound device is needed. */
static JSV10_2Machine m;
static uint8_t image[JSV10_2_ROM_SIZE], driver[RNR_CUSTOM_HEADER+9];
static RnrAssets assets;
static RnrMods mods;
static RnrRace race;
static RnrGrid grid;
static RnrCallouts voice;

static void fixture(void) {
    uint8_t *table = image+0x20b49;
    m.rom = image;
    m.rom_size = sizeof image;
    for (unsigned i = 0; i <= 40; ++i) {
        unsigned start = 41*3+18*i;
        table[3*i] = (uint8_t)start;
        table[3*i+1] = (uint8_t)(start>>8);
        if (i == 40) break;
        table[start] = 0xb0;
        table[start+9] = (uint8_t)(0x81 + 4*(i&3));
        for (unsigned n = 1; n <= 8; ++n) {
            table[start+n] = (uint8_t)(i+19*n);
            table[start+9+n] = (uint8_t)(4*i+3*n);
        }
    }
    driver[RNR_CUSTOM_HEADER] = 0xc1;
    memset(driver+RNR_CUSTOM_HEADER+1,0x76,8);
    assets.custom[0] = driver;
    assets.voice_size[0] = 9;
    mods.assets = &assets;
    for (unsigned i = 0; i < 4; ++i) {
        race.cars[i].laps = 2;
        m.wram[0x20c+i] = (uint8_t)(17+i);
    }
    m.wram[0x20f] = 40;
    race.humans = 4;
    race.random = 1;
}

static uint32_t render(unsigned n, int audible) {
    uint32_t hash = 0;
    int sound = 0;
    while (n--) {
        int16_t left = 0, right = 0;
        rnr_callouts_mix(&voice,&left,&right);
        CHECK(left == right);
        if (left) sound = 1;
        hash = (hash ^ (uint16_t)left)*16777619u;
    }
    CHECK(sound == audible);
    return hash;
}

static void reset(unsigned humans) {
    memset(&race,0,sizeof race);
    race.phase = RACE_GREEN;
    race.humans = humans;
    for (unsigned i = 0; i < 4; ++i) {
        race.cars[i].laps = 2;
        race.cars[i].hp = 5;
        grid.cars[i].hp = 6;
    }
    rnr_callouts_init(&voice,&m,&mods);
}

static void tick(RnrRaceEvents ev) {
    race.tick += 3;
    rnr_callouts_tick(&voice,&race,&grid,&ev,m.wram);
}

static void wait_updates(unsigned n) {
    while (n--) tick((RnrRaceEvents){0});
}

static void expect(unsigned word, unsigned follow) {
    CHECK(voice.word == word && voice.follow == follow);
    if (word != 255) render(300,1);
}

static void bursts(void) {
    /* A shared sound-effect bit also covers oil, mines and rear scatter. */
    reset(1);
    for (int n = 0; n < 40; ++n)
        tick((RnrRaceEvents){.fire=15,.jump=4,.boost=1,.pickup=1});
    expect(255,255);
    for (unsigned i = 0; i < 4; ++i) CHECK(!m.wram[0x232+i]);

    /* Four simultaneous singles never pool. The cartridge scans before
       adding shots, so two at the minimum interval are still silent. */
    reset(1);
    tick((RnrRaceEvents){.fire=15,.forward=15});
    wait_updates(3);
    expect(255,255);
    tick((RnrRaceEvents){.fire=15,.forward=15});
    CHECK(m.wram[0x235] == 6);
    wait_updates(3);
    expect(255,255);
    tick((RnrRaceEvents){.fire=8,.forward=8});
    CHECK(m.wram[0x235] == 7);
    expect(255,255);
    RnrRaceSpeech checkpoint;
    rnr_speech_read(&checkpoint,m.wram);
    race.paused = 1;
    tick((RnrRaceEvents){0});
    race.paused = 0;
    CHECK(m.wram[0x235] == 7);
    wait_updates(1);
    expect(40,3); /* P4 is an AI rival with a custom voice. */
    CHECK(m.wram[0x21e] == 200 && m.wram[0x235] == 6);
    for (int i = 0; i < 12; ++i) tick((RnrRaceEvents){.forward=1});
    expect(255,255);
    rnr_speech_write(m.wram,&checkpoint);
    wait_updates(1);
    expect(40,3);

    reset(1);
    for (int i = 0; i < 5; ++i) {
        tick((RnrRaceEvents){.forward=1});
        wait_updates(4);
    }
    expect(255,255); /* Slower five-update interval. */
}

static void fuse(void) {
    reset(1);
    voice.expiry = 120;
    render(300,0); /* Historical queue state is never a live tick. */
    m.wram[0x335] = 1;
    reset(1);
    tick((RnrRaceEvents){.fuse=1});
    render(60,1);
    RnrCallouts saved = voice;
    uint32_t sound = render(180,1);
    render(20,0);
    voice = saved;
    CHECK(render(180,1) == sound);
    tick((RnrRaceEvents){.fuse=3,.minigun=1});
    CHECK(voice.fuse_samples && voice.gun_samples);
    render(3200,1);
    m.wram[0x335] = 0;
    m.wram[0x333] = 1;
    reset(1);
    tick((RnrRaceEvents){.fuse=1});
    render(3200,0);
    m.wram[0x333] = 0;
}

static void minigun(void) {
    const RnrRaceEvents shot = {.fire=1,.forward=1,.minigun=1};
    reset(1);
    tick(shot);
    expect(255,255);
    render(570,1);
    RnrCallouts saved = voice;
    uint32_t tail = render(2800,1);
    CHECK(!voice.gun_samples);
    voice = saved;
    CHECK(render(2800,1) == tail);
    render(32,0);

    /* A simultaneous volley still makes one sound. SFX remains independent
       of commentary and must never interpret historical cooldown as PCM. */
    reset(1);
    tick((RnrRaceEvents){.fire=15,.forward=15,.minigun=15});
    uint32_t report = render(3200,1);
    m.wram[0x335] = 1;
    reset(1);
    tick(shot);
    CHECK(render(3200,1) == report);
    m.wram[0x335] = 0;
    m.wram[0x333] = 1;
    reset(1);
    tick(shot);
    render(3200,0);
    m.wram[0x333] = 0;
    reset(1);
    voice.cooldown = 180;
    render(3200,0);
    CHECK(voice.cooldown == 180);

    /* A full 42-round belt, followed by silence until the next cooldown,
       must generate just one named line with no stale triggers. */
    reset(1);
    unsigned calls = 0;
    for (unsigned n = 0; n < 220; ++n) {
        int fire = n < 140 && (n%10 == 0 || n%10 == 3 || n%10 == 6);
        tick(fire ? shot : (RnrRaceEvents){0});
        CHECK(m.wram[0x232] <= 7);
        if (voice.word != 255) {
            CHECK(n == 7 && voice.word == 17 && voice.follow == 3);
            ++calls;
        }
        render(1600,voice.word != 255 || voice.gun_samples);
    }
    CHECK(calls == 1 && !m.wram[0x232]);
}

static void attacks(void) {
    reset(1);
    tick((RnrRaceEvents){.hit=1,.wreck=8,.fire=1,.forward=1});
    expect(255,255); /* A CPU wreck doesn't credit a nearby human. */
    tick((RnrRaceEvents){.wreck=1,.hammered=1});
    expect(17,30);
    tick((RnrRaceEvents){.wreck=1,.mine=1});
    expect(17,31);
    tick((RnrRaceEvents){.wreck=4,.knockout=1});
    expect(17,32);
    reset(4);
    tick((RnrRaceEvents){.wreck=1,.knockout=8,.fire=3});
    expect(40,32);
    m.wram[0x1aee] = 0;
    const unsigned cycle[] = {1,2,8,0};
    for (int n = 0; n < 4; ++n) {
        tick((RnrRaceEvents){.wreck=2});
        expect(cycle[n],255);
    }
    race.cars[3].hp = 3;
    tick((RnrRaceEvents){.smoke=8});
    expect(40,37);
    race.cars[0].hp = 1;
    tick((RnrRaceEvents){.smoke=1});
    expect(255,255);
}

static void warnings(void) {
    for (unsigned i = 0; i < 4; ++i) {
        reset(1);
        race.cars[i].hp = 3;
        grid.cars[i].hp = 3;
        tick((RnrRaceEvents){.smoke=1u<<i});
        expect(255,255); /* A custom car at full health. */
        grid.cars[i].hp = 6;
        tick((RnrRaceEvents){.smoke=1u<<i});
        CHECK(voice.word == voice.name[i] && voice.follow == 37);
        render(22,1);
        RnrCallouts saved = voice;
        race.cars[i].hp = 6;
        race.cars[i^1].hp = 1;
        tick((RnrRaceEvents){.smoke=1u<<(i^1)});
        expect(voice.name[i],255); /* Finish the name, skip the stale warning. */
        voice = saved;
        race.cars[i].hp = 2;
        tick((RnrRaceEvents){0});
        expect(voice.name[i],37);
        voice = saved;
        race.cars[i].hp = 0;
        tick((RnrRaceEvents){.wreck=1u<<i});
        expect(voice.name[i],255);
    }
}

static void track(void) {
    reset(1);
    race.cars[0].road.height = 10;
    race.cars[0].height = 57*256;
    tick((RnrRaceEvents){.jump=1,.boost=1,.pickup=1});
    expect(255,255);
    race.cars[0].height = 58*256;
    wait_updates(1);
    expect(17,28);
    tick((RnrRaceEvents){.warp=1});
    expect(17,7);
    tick((RnrRaceEvents){.spin=1});
    expect(35,255);
    tick((RnrRaceEvents){.reverse_gate=4});
    expect(19,6);
    reset(1);
    race.cars[2].height = 60*256;
    tick((RnrRaceEvents){.spin=4,.warp=4,.mine=4,.lap=4});
    expect(255,255); /* Camera-only lines. */
    m.wram[0x127e] = 2;
    tick((RnrRaceEvents){.lap=1});
    expect(17,9);
    tick((RnrRaceEvents){.lap=1});
    expect(255,255);
    race.cars[0].laps = 1;
    tick((RnrRaceEvents){.lap=1});
    expect(36,255);
}

static void ranks(void) {
    reset(1);
    wait_updates(119);
    for (unsigned i = 0; i < 4; ++i) race.cars[i].rank = 1;
    wait_updates(1);
    race.cars[2].rank = race.cars[3].rank = 0;
    wait_updates(1);
    expect(255,255);
    race.cars[2].rank = race.cars[3].rank = 1;
    wait_updates(1);
    race.cars[2].rank = 0;
    wait_updates(1);
    expect(19,33);
    race.cars[3].rank = 3;
    wait_updates(1);
    expect(40,34);
    wait_updates(251);
    expect(255,255);
    wait_updates(1);
    expect(19,5);
    wait_updates(1);
    expect(40,4);
    wait_updates(100);
    expect(255,255);
}

static void awards(void) {
    reset(2);
    const uint8_t places[] = {1,2,3,0}, names[] = {40,17,18,19}, calls[] = {29,10,11,12};
    for (int i = 0; i < 4; ++i) {
        race.cars[i].place = places[i];
        race.cars[i].laps = 0;
        if (i == 3) race.phase = RACE_FINISH;
        tick((RnrRaceEvents){.finish=1u<<i,.lap=1u<<i});
        expect(255,255);
    }
    wait_updates(35);
    expect(255,255);
    rnr_callouts_init(&voice,&m,&mods);
    unsigned rank = 0;
    for (int frame = 0; frame <= 420; ++frame) {
        rnr_callouts_awards(&voice,places,frame,0);
        if (frame == 1 || frame == 161 || frame == 252 || frame == 320) {
            expect(names[rank],calls[rank]);
            ++rank;
        } else expect(255,255);
    }
    CHECK(rank == 4);
    rnr_callouts_init(&voice,&m,&mods);
    rnr_callouts_awards(&voice,places,1,0);
    rnr_callouts_awards(&voice,places,161,0);
    expect(40,29);
    rnr_callouts_awards(&voice,places,162,0);
    expect(17,10);
}

static void ninth_driver(void) {
    /* Grid command 48 maps to mixer word 49. The lead-in keeps word 48. */
    m.wram[0x20f] = 48;
    reset(4);
    CHECK(voice.name[3] == 255);
    assets.custom[8] = driver;
    assets.voice_size[8] = 9;
    assets.custom_count = 9;
    reset(4);
    tick((RnrRaceEvents){.warp=8});
    CHECK(voice.word == 49 && voice.follow == 7);
    render(20,1);
    RnrCallouts saved = voice;
    uint32_t tail = render(250,1);
    rnr_callouts_bind(&m,&mods);
    voice = saved;
    CHECK(render(250,1) == tail);
    rnr_callouts_podium(&voice,3,0);
    expect(49,29);
    rnr_callouts_wheel(&voice,&m,&mods,3,0);
#ifdef RNR_COMEBACK_CLIP
    expect(48,49);
#else
    expect(49,255);
#endif
    rnr_callouts_wheel(&voice,&m,&mods,3,1);
    expect(8,255);
}

int main(void) {
    fixture();
    m.wram[0x1aed] = 1;
    for (unsigned grid = 0; grid < 2; ++grid) {
        reset(1);
        race.phase = RACE_GRID;
        race.countdown = 41;
        wait_updates(1);
        expect(255,255);
        race.countdown = 40;
        wait_updates(1);
        expect(38+grid,255);
    }
    reset(4);
    tick((RnrRaceEvents){.warp=8});
    CHECK(voice.word == 40 && voice.follow == 7);
    render(41,1);
    RnrCallouts saved = voice;
    render(35,1);
    CHECK(voice.word == 7);
    voice = saved;
    uint32_t output = render(250,1);
    RnrCallouts end = voice;
    rnr_callouts_bind(&m,&(RnrMods){0});
    rnr_callouts_bind(&m,&mods);
    voice = saved;
    CHECK(render(250,1) == output && !memcmp(&voice,&end,sizeof end));
    bursts();
    fuse();
    minigun();
    attacks();
    warnings();
    track();
    ranks();
    awards();
    ninth_driver();
    m.wram[0x335] = 1;
    reset(2);
    tick((RnrRaceEvents){.knockout=2});
    render(300,0);
    int16_t left = -1234, right = 5678;
    rnr_callouts_mix(&voice,&left,&right);
    CHECK(left == -1234 && right == 5678);
    puts("callouts: player and rival triggers, bursts, fuse, minigun, cooldowns, awards, mute and restore passed");
    return 0;
}
