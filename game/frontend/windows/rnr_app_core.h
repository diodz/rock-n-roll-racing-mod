#ifndef RNR_APP_CORE_H
#define RNR_APP_CORE_H

#include "rnr_static_recomp.h"
#ifdef __EMSCRIPTEN__
#include "v10_2_machine.h"
#endif

#ifdef __cplusplus
extern "C" {
#endif

/* Optional, once before the first step. Stock snapshots keep their original
   format. Each nonempty asset pack has a separate snapshot namespace. */
int rnr_recomp_assets(RockNRollRacingRecomp *instance, const uint8_t *pack,
                      size_t size, char *error, size_t error_capacity);
const char *rnr_recomp_asset_id(const RockNRollRacingRecomp *instance);
/* Each bit selects one local or network pad. Physical inputs remain unchanged
   in menus, demos and pause. Supply one word per seat. */
void rnr_recomp_auto_gas(const RockNRollRacingRecomp *instance,
                         unsigned enabled, uint16_t *pads, unsigned seats);
unsigned rnr_recomp_render_count(const RockNRollRacingRecomp *instance);

#ifdef __EMSCRIPTEN__
const uint8_t *rnr_recomp_rom(const RockNRollRacingRecomp *instance);
void rnr_recomp_native_race(RockNRollRacingRecomp *instance, int enabled);
unsigned rnr_recomp_native_frames(const RockNRollRacingRecomp *instance);
void rnr_recomp_require_pixels(RockNRollRacingRecomp *instance);
int rnr_recomp_replay(RockNRollRacingRecomp *instance, uint16_t p1, uint16_t p2);
#ifdef RNR_INDEPENDENT
struct RnrResume;
struct RnrAssets;
struct RnrOpening;
int rnr_recomp_valid_opening(const void *data, const struct RnrOpening *opening);
struct RnrDriverMenu;
struct RnrReview;
int rnr_recomp_valid_review(const void *data, const struct RnrReview *review, unsigned seats,
                            unsigned tour, unsigned heroes, int champion);
struct RnrPodium;
int rnr_recomp_valid_podium(const void *data, const struct RnrPodium *podium, unsigned seats);
struct RnrShop;
int rnr_recomp_valid_shop(const void *data, const struct RnrShop *shop, unsigned count);
int rnr_recomp_valid_flow(const void *data, unsigned count);
int rnr_recomp_valid_card(const void *data, const struct RnrDriverMenu *card, unsigned count);
const struct RnrAssets *rnr_recomp_art(const RockNRollRacingRecomp *game);
int rnr_recomp_restore_grid(RockNRollRacingRecomp *game, const struct RnrResume *record);
size_t rnr_recomp_fast_size(void);
int rnr_recomp_fast_write(RockNRollRacingRecomp *game, void *data);
int rnr_recomp_fast_read(RockNRollRacingRecomp *game, const void *data);
#endif
size_t rnr_recomp_state_size(void);
int rnr_recomp_state_write(const RockNRollRacingRecomp *instance, void *data, size_t size);
int rnr_recomp_state_read(RockNRollRacingRecomp *instance, const void *data, size_t size);
uint32_t rnr_recomp_state_hash(const RockNRollRacingRecomp *instance);
const uint8_t *rnr_recomp_resource(const RockNRollRacingRecomp *instance, unsigned id);
const uint8_t *rnr_recomp_gameplay(const RockNRollRacingRecomp *instance);
int rnr_recomp_drivers(RockNRollRacingRecomp *instance, int seats,
                       uint16_t p3, uint16_t p4);
void rnr_recomp_release_drivers(RockNRollRacingRecomp *instance);
int rnr_recomp_profile(RockNRollRacingRecomp *instance, int car, int hero,
                       int model, unsigned upgrades);
int rnr_recomp_points(RockNRollRacingRecomp *instance, int p3, int p4);
uint32_t rnr_recomp_event(const RockNRollRacingRecomp *instance, unsigned event);
unsigned rnr_recomp_roster(const RockNRollRacingRecomp *instance);
int rnr_recomp_voice_driver(const RockNRollRacingRecomp *instance, uint8_t voice);
unsigned rnr_recomp_settings(const RockNRollRacingRecomp *instance);
#ifdef RNR_LIBRARY
int rnr_recomp_title_load(RockNRollRacingRecomp *instance, const char *path,
                          char *error, size_t error_capacity);
#if defined(RNR_PHYSICS_NATIVE) || defined(RNR_PHYSICS_CHECK)
int rnr_recomp_opponents(RockNRollRacingRecomp *instance, const unsigned choices[4]);
#endif
int rnr_recomp_fleet(RockNRollRacingRecomp *instance, const uint8_t *data, size_t size);
int rnr_recomp_series(RockNRollRacingRecomp *instance, const uint8_t *data, size_t size);
int rnr_recomp_series_round(const RockNRollRacingRecomp *instance);
int rnr_recomp_series_busy(const RockNRollRacingRecomp *instance);
int rnr_recomp_series_restart(RockNRollRacingRecomp *instance);
#endif
uint8_t *rnr_recomp_ram(RockNRollRacingRecomp *instance);
uint8_t *rnr_recomp_menu(RockNRollRacingRecomp *instance);
const JSV10_2Machine *rnr_recomp_race(const RockNRollRacingRecomp *instance);
/* Read-only camera access also covers solo careers, without enabling any
   multiplayer input, scoring or profile hooks. Zero when no race is drawable. */
const JSV10_2Machine *rnr_recomp_render_state(const RockNRollRacingRecomp *instance);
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
