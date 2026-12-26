#ifndef RNR_RACE_HOST_H
#define RNR_RACE_HOST_H
#include "rnr_grid10.h"
#include "rnr_callouts.h"

/* Race model and mixer. The ring also captures the announcer counters in
   machine memory. The static course and projection stay outside the ring. */
typedef struct RnrResume {
    RnrRace race;
    RnrCallouts voice;
    /* Bit 0 routes the solo pad. Bit 1 pins driving and finish rules
       at grid entry, without changing the historical checkpoint layout. */
    uint8_t routing, sound_phase;
} RnrRunning;
const RnrGrid *rnr_running_grid(void);
const RnrRace *rnr_running_race(void);
const RnrRunning *rnr_running(void);
int rnr_independent(int enabled);
int rnr_independent_enabled(void);
int rnr_race_slots(void);
int rnr_historical_calls(const uint8_t *ram);
void rnr_race_options(const RnrMods *mods, const uint8_t profiles[4]);
void rnr_race_seats(unsigned n);
void rnr_race_mix(int16_t *left,int16_t *right);
void rnr_race_reset(void);
int rnr_race_open(const JSV10_2Machine *m, const RnrMods *mods, const uint8_t profiles[4], unsigned seats);
int rnr_race_reload(const JSV10_2Machine *m, const RnrMods *mods, const uint8_t profiles[4], const RnrRunning *saved);
void rnr_race_rewind(const RnrRunning *saved);
const JSV10_2Machine *rnr_projection(const JSV10_2Machine *m);
int rnr_race_advance(JSV10_2Machine *m, const uint16_t pads[4]);
int rnr_race_close(JSV10_2Machine *m, RnrMods *mods);
#endif
