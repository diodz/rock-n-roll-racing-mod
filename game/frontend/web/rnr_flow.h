#ifndef RNR_FLOW_H
#define RNR_FLOW_H
#include "rnr_mods.h"
#include "rnr_wheel.h"

/* Scene control is stored with the full checkpoint. Rollback slots only
   need the race, because the control record stays frozen while racing. */
enum { FLOW_OFFSET=0x1fd00, FLOW_INTRO=1, FLOW_TITLE, FLOW_CAREER, FLOW_DEMO, FLOW_VERSUS };
static inline int rnr_flow_active(const uint8_t *r) {
    return r && r[FLOW_OFFSET] == 'R' && r[FLOW_OFFSET+1] == 'N' &&
           r[FLOW_OFFSET+2] == 'R' && r[FLOW_OFFSET+3] == 12;
}
static inline int rnr_flow_intro(const uint8_t *r) {
    return rnr_flow_active(r) && r[FLOW_OFFSET+4] == FLOW_INTRO;
}
static inline int rnr_flow_demo(const uint8_t *r) {
    return rnr_flow_active(r) && r[FLOW_OFFSET+4] == FLOW_DEMO;
}
int rnr_flow_enabled(void);
int rnr_wheel_skills_active(const uint8_t *r);
unsigned rnr_advanced_level(const uint8_t *r, unsigned seat, unsigned kind);
void rnr_advanced_buy(uint8_t *r, unsigned seat, unsigned kind);
void rnr_trade_in(uint8_t *r, unsigned seat);
int rnr_flow_single(const uint8_t *r);
void rnr_wheel_latch(uint8_t *r, const uint16_t held[4]);
int rnr_flow_tick(JSV10_2Machine *m, RnrMods *mods, const uint8_t profiles[4], uint16_t pads[4]);
int rnr_flow_valid(const uint8_t *r, unsigned count);
void rnr_flow_mix(uint8_t *r, int16_t *left, int16_t *right);
#endif
