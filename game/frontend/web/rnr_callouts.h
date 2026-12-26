#ifndef RNR_CALLOUTS_H
#define RNR_CALLOUTS_H

#include "rnr_mods.h"
#include "rnr_race.h"

/* Command IDs and decoder history only. Immutable samples are rebound
   from the approved library and driver pack when restoring a full save. */
typedef struct {
    int16_t history[4];
    uint16_t sample, phase, duck;
    /* The historical queue and the live gun mixer are mutually exclusive. */
    union { uint16_t cooldown, gun_samples; };
    uint8_t enabled, name[4], rank[4];
    union { uint8_t wrong, spray_low; };
    union { uint8_t last_lap, rules; };
    uint8_t word, follow;
    union { uint8_t pending_name, warning_car; }; /* Old queue or live warning owner. */
    union { uint8_t pending_phrase, spray_high; };
    union { uint8_t priority, next_award; };
    union { uint8_t expiry, fuse_samples; }; /* Historical queue or live fuse tick. */
} RnrCallouts;

/* The original $0216..$0235 race counters and two persistent selectors
   live in the machine save. Fast rollback must also restore these bytes. */
typedef struct {
    uint16_t damage, spin, launch, warp, fury, wrong, lead, last, dominant, lost;
    uint8_t first_time[4], last_time[4], shots[4];
    uint8_t intro, wreck;
} RnrRaceSpeech;
void rnr_speech_read(RnrRaceSpeech *s, const uint8_t *ram);
void rnr_speech_write(uint8_t *ram, const RnrRaceSpeech *s);

void rnr_callouts_bind(const JSV10_2Machine *m, const RnrMods *mods);
void rnr_callouts_init(RnrCallouts *v, const JSV10_2Machine *m, const RnrMods *mods);
void rnr_callouts_wheel(RnrCallouts *v, const JSV10_2Machine *m, const RnrMods *mods,
                        unsigned player, int awarded);
void rnr_callouts_podium(RnrCallouts *v, unsigned car, unsigned rank);
void rnr_callouts_awards(RnrCallouts *v, const uint8_t places[4], unsigned frame, int historical);
void rnr_callouts_tick(RnrCallouts *v, const RnrRace *r, const RnrGrid *g,
                       const RnrRaceEvents *ev, uint8_t *ram);
void rnr_callouts_replay(RnrCallouts *v, const RnrRace *r, const RnrRaceEvents *ev, int refined, int legacy);
void rnr_callouts_mix(RnrCallouts *v, int16_t *left, int16_t *right);

#endif
