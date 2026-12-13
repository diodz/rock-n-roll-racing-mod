#ifndef RNR_APP_CORE_H
#define RNR_APP_CORE_H

#include "rnr_static_recomp.h"
#ifdef __EMSCRIPTEN__
#include "v10_2_machine.h"
#endif

#ifdef __cplusplus
extern "C" {
#endif

#ifdef __EMSCRIPTEN__
int rnr_recomp_drivers(RockNRollRacingRecomp *instance, int seats,
                       uint16_t p3, uint16_t p4);
void rnr_recomp_release_drivers(RockNRollRacingRecomp *instance);
int rnr_recomp_profile(RockNRollRacingRecomp *instance, int car, int hero,
                       int model, unsigned upgrades);
int rnr_recomp_points(RockNRollRacingRecomp *instance, int p3, int p4);
uint32_t rnr_recomp_event(const RockNRollRacingRecomp *instance, unsigned event);
const uint8_t *rnr_recomp_ram(const RockNRollRacingRecomp *instance);
uint8_t *rnr_recomp_menu(RockNRollRacingRecomp *instance);
const JSV10_2Machine *rnr_recomp_race(const RockNRollRacingRecomp *instance);
#endif

int rnr_recomp_write_diagnostic_log(
    const RockNRollRacingRecomp *instance, const char *path,
    const char *screenshot_path, char *error, size_t error_capacity);
int rnr_recomp_append_diagnostic_log(
    const RockNRollRacingRecomp *instance, const char *path,
    const char *section_title, char *error, size_t error_capacity);

#ifdef __cplusplus
}
#endif
#endif
