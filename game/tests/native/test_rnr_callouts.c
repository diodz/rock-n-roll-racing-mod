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

int main(void) {
    fixture();
    RnrRaceEvents events = {0};
    rnr_callouts_init(&voice,&m,&mods);
    rnr_callouts_tick(&voice,&race,&events);
    CHECK(voice.word == 38);
    render(200,1);
    race.phase = RACE_GREEN;
    events.boost = 8;
    rnr_callouts_init(&voice,&m,&mods);
    rnr_callouts_tick(&voice,&race,&events);
    CHECK(voice.word == 40 && voice.follow == 7);
    render(41,1);
    RnrCallouts saved = voice;
    render(35,1);
    CHECK(voice.word == 7);
    voice = saved;
    uint32_t output = render(250,1);
    RnrCallouts end = voice;
    /* A full reload can recreate the source table anywhere. */
    rnr_callouts_bind(&m,&(RnrMods){0});
    rnr_callouts_bind(&m,&mods);
    voice = saved;
    CHECK(render(250,1) == output && !memcmp(&voice,&end,sizeof end));

    rnr_callouts_init(&voice,&m,&mods);
    events = (RnrRaceEvents){.pickup=1,.finish=2,.boost=8};
    race.cars[1].place = 1;
    rnr_callouts_tick(&voice,&race,&events);
    CHECK(voice.word == 18 && voice.follow == 10);
    render(300,1);
    m.wram[0x335] = 1;
    rnr_callouts_init(&voice,&m,&mods);
    rnr_callouts_tick(&voice,&race,&events);
    render(300,0);
    int16_t left = -1234, right = 5678;
    rnr_callouts_mix(&voice,&left,&right);
    CHECK(left == -1234 && right == 5678);
    puts("callouts: countdown, custom names, queue, mute and mid-word restore passed");
    return 0;
}
