#include <emscripten/emscripten.h>
#include <emscripten/heap.h>
#include <string.h>
#include "rnr_app_core.h"
#include "rnr_session.h"
#ifdef RNR_INDEPENDENT
#include "rnr_flow.h"
#include "rnr_intro12.h"
#include "rnr_password.h"
#include "rnr_versus.h"
#include "rnr_options.h"
#include "rnr_race_host.h"
#include "rnr_opening.h"
#include "rnr_opening_art.h"
#include "rnr_driver_menu.h"
#include "rnr_shop.h"
#include "rnr_podium.h"
#include "rnr_review.h"
#include "rnr_results_art.h"
#include "rnr_review_art.h"
#include "rnr_garage_art.h"
#include "rnr_driver_art.h"
#endif
#include "rnr_views.h"
#include "rnr_menu_pixels.h"
#include "rnr_rom_audit.h"
#ifdef RNR_LIBRARY
#include "rnr_series.h"
#include "rnr_fleet.h"
#endif

#ifndef RNR_FAMILY
/* Private web build. The compiler places the verified local import in a
   WebAssembly data segment. No file system access is needed at runtime. */
static const uint8_t library[] = {
#embed "../../../.local/build/game.rnrlib"
};
_Static_assert(sizeof(library) == RNR_LIBRARY_SIZE, "Expected the private resource library");
#endif
static RockNRollRacingRecomp *game;
static char error[512];
static int16_t samples[8192 * RNR_RECOMP_AUDIO_CHANNELS];

EMSCRIPTEN_KEEPALIVE const char *rnr_error(void) {
    return error[0] ? error : rnr_recomp_last_error(game);
}
static int in_memory(const void *data, size_t size) {
    const size_t end = emscripten_get_heap_size();
    return data && size <= end && (uintptr_t)data <= end - size;
}

#ifdef RNR_NATIVE_ONLY
EMSCRIPTEN_KEEPALIVE int rnr_native_only(void) { return 1; }
#endif
#ifdef RNR_FAMILY
/* The caller can free the staging buffer immediately after boot. */
EMSCRIPTEN_KEEPALIVE const uint8_t *rnr_boot_from_bytes(const uint8_t *bytes, size_t size) {
#ifdef RNR_LIBRARY
    if (!in_memory(bytes, size) || size != RNR_LIBRARY_SIZE) {
        strcpy(error, "Expected a verified game library.");
#else
    if (!in_memory(bytes, size) || size != RNR_RECOMP_ROM_SIZE) {
        strcpy(error, "Expected a verified 1 MiB USA cartridge.");
#endif
        return NULL;
    }
    if (game) rnr_recomp_destroy(game);
    game = NULL;
    error[0] = 0;
#ifndef RNR_NATIVE_ONLY
    js_v10_2_batch_bus(1);
#endif
    if (!rnr_recomp_create(&game, bytes, size, error, sizeof(error))) return NULL;
    if (!rnr_session_init(game, 0)) return NULL;
    return rnr_recomp_rom(game);
}
EMSCRIPTEN_KEEPALIVE uint32_t rnr_legacy_hash(void) {
    return rnr_recomp_state_hash(game);
}
#endif
EMSCRIPTEN_KEEPALIVE int rnr_step_replay(uint16_t p1, uint16_t p2) {
    error[0] = 0;
    return rnr_recomp_replay(game, p1, p2);
}
#ifdef RNR_LIBRARY
EMSCRIPTEN_KEEPALIVE int rnr_title(void) {
#ifdef RNR_NATIVE_ONLY
    if (!rnr_recomp_title_load(game, "/race.scsnap", error, sizeof(error))) return 0;
#endif
#ifdef RNR_INDEPENDENT
    rnr_race_reset();
    rnr_opening_restore(NULL);
    rnr_driver_reset();
    rnr_shop_reset();
    rnr_podium_restore(NULL);
    rnr_review_restore(NULL);
#endif
#ifdef RNR_NATIVE_ONLY
    return 1;
#else
    return rnr_recomp_title_load(game, "/race.scsnap", error, sizeof(error));
#endif
}
#endif
EMSCRIPTEN_KEEPALIVE size_t rnr_state_size(void) {
    return rnr_session_size();
}
EMSCRIPTEN_KEEPALIVE int rnr_state_write(void *data, size_t size) {
    error[0] = 0;
    if (game && in_memory(data, size) && rnr_session_write(data, size)) return 1;
    strcpy(error, "Cannot capture this rollback slot.");
    return 0;
}
EMSCRIPTEN_KEEPALIVE int rnr_state_read(const void *data, size_t size) {
    error[0] = 0;
    if (game && in_memory(data, size) && rnr_session_read(data, size)) return 1;
    strcpy(error, "Invalid or incompatible rollback slot.");
    return 0;
}
EMSCRIPTEN_KEEPALIVE uint32_t rnr_state_hash(void) {
    return game ? rnr_session_hash() : 0;
}
#ifndef RNR_FAMILY
/* On success the host worker also uses this view to decode showroom art. */
EMSCRIPTEN_KEEPALIVE const uint8_t *rnr_boot(void) {
    if (game) rnr_recomp_destroy(game);
    game = NULL;
    error[0] = 0;
#ifndef RNR_NATIVE_ONLY
    js_v10_2_batch_bus(1);
#endif
    if (!rnr_recomp_create(&game, library, sizeof(library), error, sizeof(error)))
        return NULL;
    return rnr_session_init(game, 0) ? library : NULL;
}
#endif
EMSCRIPTEN_KEEPALIVE int rnr_assets(const uint8_t *pack, size_t size) {
    return rnr_recomp_assets(game, pack, size, error, sizeof(error)) && rnr_session_init(game, 0);
}
EMSCRIPTEN_KEEPALIVE const uint8_t *rnr_resource(unsigned id) {
    return rnr_recomp_resource(game, id);
}
EMSCRIPTEN_KEEPALIVE const uint8_t *rnr_gameplay(void) {
    return rnr_recomp_gameplay(game);
}
EMSCRIPTEN_KEEPALIVE const char *rnr_asset_id(void) {
    return rnr_recomp_asset_id(game);
}
EMSCRIPTEN_KEEPALIVE int rnr_reset(void) {
    error[0] = 0;
    rnr_recomp_release_drivers(game);
    return rnr_recomp_reset(game, error, sizeof(error)) && rnr_session_init(game, 1);
}
EMSCRIPTEN_KEEPALIVE int rnr_step(uint16_t p1, uint16_t p2) {
    error[0] = 0;
    return rnr_recomp_advance_two_player(game, p1, p2, 1, NULL);
}
#if defined(RNR_PHYSICS_NATIVE) || defined(RNR_PHYSICS_CHECK)
EMSCRIPTEN_KEEPALIVE int rnr_opponents(unsigned a, unsigned b, unsigned c, unsigned d) {
    return rnr_recomp_opponents(game, (unsigned[]){a,b,c,d});
}
#endif
EMSCRIPTEN_KEEPALIVE int rnr_mods(int circuit, int speed_percent, int jet_skips) {
    return rnr_recomp_set_race(game, circuit, speed_percent, jet_skips);
}
#ifdef RNR_INDEPENDENT
EMSCRIPTEN_KEEPALIVE int rnr_weapon_damage(const uint8_t *data, size_t size) {
    error[0] = 0;
    if (game && !rnr_running() && ((!data && !size) || in_memory(data,size)) &&
        rnr_grid_damage(data,size)) return 1;
    strcpy(error, "Cannot install these weapon damage settings.");
    return 0;
}
#endif
#ifdef RNR_LIBRARY
EMSCRIPTEN_KEEPALIVE int rnr_body(unsigned car, const uint32_t *data, size_t size) {
    if (!data && !size) return rnr_view_sheet(car, NULL);
    if (size != RNR_SHEET_WORDS * sizeof *data || ((uintptr_t)data & 3) || !in_memory(data, size)) return 0;
    return rnr_view_sheet(car, data);
}
EMSCRIPTEN_KEEPALIVE int rnr_fleet(const uint8_t *data, size_t size) {
    error[0] = 0;
    if (((!data && !size) || in_memory(data, size)) && rnr_recomp_fleet(game, data, size)) {
        for (unsigned i = 0; i <= RNR_HATCH_SHEET; ++i) rnr_view_sheet(i, NULL);
        return 1;
    }
    strcpy(error, "Invalid vehicle designs or assignments.");
    return 0;
}
EMSCRIPTEN_KEEPALIVE int rnr_series(const uint8_t *data, size_t size) {
    error[0] = 0;
    if (((!data && !size) || in_memory(data, size)) && rnr_recomp_series(game, data, size))
        return 1;
    strcpy(error, "Invalid championship schedule or course.");
    return 0;
}
EMSCRIPTEN_KEEPALIVE int rnr_series_round(void) {
    return rnr_recomp_series_round(game);
}
EMSCRIPTEN_KEEPALIVE int rnr_series_busy(void) {
    return rnr_recomp_series_busy(game);
}
EMSCRIPTEN_KEEPALIVE int rnr_series_restart(void) {
    return rnr_recomp_series_restart(game);
}
#endif
EMSCRIPTEN_KEEPALIVE int rnr_drivers(int seats, uint16_t p3, uint16_t p4) {
    return rnr_recomp_drivers(game, seats, p3, p4);
}
EMSCRIPTEN_KEEPALIVE void rnr_release(void) {
    rnr_recomp_release_drivers(game);
}
EMSCRIPTEN_KEEPALIVE int rnr_profile(int car, int hero, int model, unsigned upgrades) {
    return rnr_recomp_profile(game, car, hero, model, upgrades);
}
EMSCRIPTEN_KEEPALIVE uint32_t rnr_event(unsigned event) {
    return rnr_recomp_event(game, event);
}
EMSCRIPTEN_KEEPALIVE int rnr_points(int p3, int p4) {
    return rnr_recomp_points(game, p3, p4);
}
EMSCRIPTEN_KEEPALIVE const uint8_t *rnr_career_ram(void) {
    return rnr_recomp_ram(game);
}
EMSCRIPTEN_KEEPALIVE uint8_t *rnr_menu(void) {
    return rnr_recomp_menu(game);
}
/* These short-lived views stay inside the host worker. Keep the existing
   two-port race gate for multiplayer logic, independent of presentation. */
EMSCRIPTEN_KEEPALIVE const uint8_t *rnr_race_ram(void) {
    const JSV10_2Machine *m = rnr_recomp_race(game);
    return m ? m->wram : NULL;
}
EMSCRIPTEN_KEEPALIVE unsigned rnr_render_count(void) {
    return rnr_recomp_render_count(game);
}
/* A pose request can precede its tile upload by two frames. Match the
   actual 6 x 6 sprite tiles (including active frame replacements) so HD
   overlays never lead the car or its shadow on quick turns. */
static int same_pose(const JSV10_2Machine *m, unsigned car, unsigned frame) {
    static const unsigned tiles[] = {0,6,0x60,0x66};
    const uint8_t *src = RNR_TABLE(m->rom, 0x50000u + frame * 0x480u);
    const uint8_t *dst = m->ppu.vram + 0x4000u + tiles[car] * 32u;
    unsigned y;
    for (y=0; y<6; ++y) {
#ifdef RNR_ROM_AUDIT
        rnr_rom_mark(RNR_CAMERA, (unsigned)(src - m->rom) + 192u*y, 192u);
#endif
        if (memcmp(src + 192u*y, dst + 512u*y, 192u)) return 0;
    }
    return 1;
}
EMSCRIPTEN_KEEPALIVE int rnr_render_pose(unsigned car) {
    const JSV10_2Machine *m = rnr_recomp_render_state(game);
    unsigned base, pose, i;
    if (!m || car>=4 || !rnr_model_valid(m->wram[0xdf2u+car])) return -1;
    base = rnr_chassis(m->wram[0xdf2u+car])*45u;
    pose = m->wram[0xb37u+car];
    pose += pose<45u ? base : 180u;
    if (pose<230u && same_pose(m,car,pose)) return (int)pose;
    for (i=base; i<base+45u; ++i)
        if (same_pose(m,car,i)) return (int)i;
    for (i=225; i<230; ++i)
        if (same_pose(m,car,i)) return (int)i;
    return -1;
}
EMSCRIPTEN_KEEPALIVE const uint8_t *rnr_vram(void) {
    const JSV10_2Machine *m = rnr_recomp_render_state(game);
    return m ? m->ppu.vram : NULL;
}
EMSCRIPTEN_KEEPALIVE const uint16_t *rnr_colors(void) {
    const JSV10_2Machine *m = rnr_recomp_render_state(game);
    return m ? m->ppu.cgram : NULL;
}
EMSCRIPTEN_KEEPALIVE int rnr_look_ahead(unsigned car) {
    const JSV10_2Machine *m = rnr_recomp_render_state(game);
    if (!m || car >= 4) return 0;
    unsigned angle = m->wram[0x0c7a + car] & 31u;
    int y = 44 + (int8_t)RNR_BYTE(m->rom, 0x5bcc + angle, RNR_CAMERA);
    return RNR_BYTE(m->rom, 0x5b8c + angle, RNR_CAMERA) | (y << 8);
}
EMSCRIPTEN_KEEPALIVE void rnr_native_race(int enabled) {
    rnr_recomp_native_race(game, enabled);
}
EMSCRIPTEN_KEEPALIVE unsigned rnr_native_frames(void) {
    return rnr_recomp_native_frames(game);
}
#ifdef RNR_LIBRARY
EMSCRIPTEN_KEEPALIVE unsigned rnr_native_waits(void) {
#ifdef RNR_NATIVE_ONLY
    return 0;
#else
    return js_v10_2_wait_instructions();
#endif
}
EMSCRIPTEN_KEEPALIVE unsigned rnr_native_polls(void) {
#ifdef RNR_NATIVE_ONLY
    return 0;
#else
    return js_v10_2_sound_poll_instructions();
#endif
}
#endif
#ifdef RNR_INDEPENDENT
EMSCRIPTEN_KEEPALIVE int rnr_finish_light(void) {
    const RnrRunning *live = rnr_running();
    if (live) {
        const RnrRace *race = &live->race;
        if (!(live->routing & 2)) return 15;
        if (race->phase == RACE_PODIUM) return 0;
        if (race->phase != RACE_FINISH) return 15;
        int left = 3 * race->countdown - (int)(race->tick % 3);
        return left < 15 ? left : 15;
    }
    /* Do not expose the stale grid buffer while the results load. */
    const uint8_t *r = rnr_recomp_ram(game);
    if (r && r[0x328] == 3 && r[0xbfe] && (r[0x355] == 26 || r[0x355] == 2 ||
        (!r[0x355] && (!r[0x356] || r[0x356] == 6) && !r[0x35f]))) return 0;
    return 15;
}

int rnr_camera_begin(int wide, int hd, int light);
const RnrView *rnr_camera_draw(unsigned car);

static void shade(uint32_t *rgba, const uint32_t *source, unsigned light) {
    for (unsigned i=0; i<RNR_MENU_WIDTH*RNR_MENU_HEIGHT; ++i) {
        uint32_t c = source[i];
        rgba[i] = 0xff000000u | (c & 255)*light/15 |
                  ((c>>8 & 255)*light/15)<<8 | ((c>>16 & 255)*light/15)<<16;
    }
}

/* In a native game the camera normally supplies the race picture. A
   quicksave may also request a single classic-sized still mid-race. */
static int native_frame(uint32_t *rgba, const uint8_t *r) {
    const uint8_t *store = rnr_recomp_rom(game);
    if (rnr_flow_intro(r)) return rnr_intro12(rgba,store,rnr_recomp_current_frame(game));
    if (rnr_versus_active(r)) return rnr_versus_art(rgba,store,rnr_recomp_art(game),r);
    if (r[0x355] == 8) return rnr_password_art(rgba,store,r);
    if (r[0x355] == 12) {
        int unused;
        return rnr_opening_art(rgba,store,OPEN_TITLE,0,0,31,0,0,&unused);
    }
    if (rnr_running()) {
        int light = rnr_finish_light();
        if (!rnr_camera_begin(0,0,0)) return 0;
        const RnrView *view = rnr_camera_draw(0);
        if (!view) return 0;
        shade(rgba,view->pixels,light);
        return 1;
    }
    if (r[0x35f]) return 0;
    for (unsigned i=0; i<RNR_MENU_WIDTH*RNR_MENU_HEIGHT; ++i) rgba[i] = 0xff000000u;
    return 1;
}
#endif

static const uint32_t *legacy_pixels(void) {
#ifdef RNR_NATIVE_ONLY
    strcpy(error,"No native scene to draw.");
    return NULL;
#else
    rnr_recomp_require_pixels(game);
    return rnr_recomp_frame_bgra(game);
#endif
}

static const uint32_t *draw_menu(uint32_t *rgba, unsigned choice, int locked, int *gold) {
    rnr_hatch_reset();
    *gold = 0;
#ifdef RNR_INDEPENDENT
    const RnrOpening *opening = rnr_opening();
    if (opening) {
        const uint8_t *r = rnr_recomp_ram(game);
        unsigned light = r[0x35f];
        if (opening->page == OPEN_TITLE)
            light = opening->delay && opening->delay < 31 ? opening->delay : 31;
        if (!rnr_opening_art(rgba,rnr_recomp_rom(game),opening->page,r[0x13b8],
                             r[0x13b6] <= 20,light,choice,locked,gold)) {
            strcpy(error,"Cannot draw the opening menu.");
            return NULL;
        }
        if (opening->page == OPEN_TITLE && opening->leaving) shade(rgba,rgba,r[0x35f]);
        return rgba;
    }
    const RnrReview *review = rnr_review();
    if (review) {
        const uint8_t *r = rnr_recomp_ram(game), *store = rnr_recomp_rom(game);
        if (rnr_champion_active()) {
            if (rnr_champion_art(rgba,store,rnr_recomp_art(game),r[0x26f],r[0x35f])) return rgba;
        } else if (rnr_review_art(rgba,store,rnr_recomp_art(game),r,review)) return rgba;
        strcpy(error,"Cannot draw the division review.");
        return NULL;
    }
    const RnrPodium *podium = rnr_podium();
    if (podium) {
        const uint8_t *r = rnr_recomp_ram(game);
        int8_t ids[4];
        for (unsigned i = 0; i < 4; ++i) ids[i] = rnr_recomp_voice_driver(game,r[0x20c+i]);
        if (rnr_results_art(rgba,rnr_recomp_rom(game),rnr_recomp_art(game),r,ids,
                            podium->frame,podium->humans,podium->retired)) return rgba;
        strcpy(error,"Cannot draw the race results.");
        return NULL;
    }
    const RnrShop *shop = rnr_shop();
    if (shop) {
        const uint8_t *r = rnr_recomp_ram(game), *store = rnr_recomp_rom(game);
        if (shop->mode == SHOP_DEALER) {
            RnrShopView view = rnr_dealer_view(r);
            if (rnr_shop_art(rgba,store,&view)) return rgba;
        } else if (shop->mode == SHOP_PARTS) {
            if (rnr_parts_art(rgba,store,r)) return rgba;
        } else if (shop->mode == SHOP_OPTIONS) {
            if (rnr_options_art(rgba,store,r)) return rgba;
        } else if (rnr_garage_art(rgba,store,rnr_recomp_art(game),r,shop->player,
                                   shop->rival,shop->cursor,shop->ticks)) return rgba;
        strcpy(error,"Cannot draw the career shop.");
        return NULL;
    }
    const RnrDriverMenu *card = rnr_driver_menu();
    if (card) {
        unsigned light = rnr_recomp_ram(game)[0x35f] & 15;
        if (rnr_driver_art(rgba,rnr_recomp_rom(game),rnr_recomp_art(game),
                           card->hero,card->player,light,rnr_driver_left(),card->ticks)) return rgba;
        strcpy(error,"Cannot draw driver selection.");
        return NULL;
    }
    const uint8_t *r = rnr_recomp_ram(game);
    if (rnr_flow_active(r)) {
        if (native_frame(rgba,r)) return rgba;
        strcpy(error,"Cannot draw the current native scene.");
        return NULL;
    }
#endif
    const uint32_t *raw = legacy_pixels();
    if (!raw) return NULL;
    *gold = rnr_prepare_menu(rgba,raw,choice,locked);
    return rgba;
}

static int count_gold;
EMSCRIPTEN_KEEPALIVE const int32_t *rnr_hatch_draws(void) {
    return rnr_hatch_metadata();
}
EMSCRIPTEN_KEEPALIVE const int32_t *rnr_model_draws(void) {
    return rnr_model_metadata();
}
EMSCRIPTEN_KEEPALIVE const uint32_t *rnr_model_background(void) {
    return rnr_model_backdrop();
}
EMSCRIPTEN_KEEPALIVE const uint32_t *rnr_menu_pixels(unsigned choice, int locked) {
    static uint32_t rgba[RNR_MENU_WIDTH * RNR_MENU_HEIGHT];
    return draw_menu(rgba,choice,locked,&count_gold);
}

EMSCRIPTEN_KEEPALIVE const uint32_t *rnr_pixels(void) {
#ifdef RNR_INDEPENDENT
    if (rnr_flow_active(rnr_recomp_ram(game))) {
        /* Raw-frame callers expect BGRA without the player-count overlay. */
        static uint32_t bgra[RNR_MENU_WIDTH * RNR_MENU_HEIGHT];
        int unused;
        if (!draw_menu(bgra,0,0,&unused)) return NULL;
        rnr_convert_pixels(bgra,bgra,RNR_MENU_WIDTH*RNR_MENU_HEIGHT);
        return bgra;
    }
#endif
    return legacy_pixels();
}
EMSCRIPTEN_KEEPALIVE int rnr_count_gold(void) {
    return count_gold;
}
EMSCRIPTEN_KEEPALIVE unsigned rnr_frame(void) {
    return rnr_recomp_current_frame(game);
}

/* Every view borrows the same worker scratch area. Decode the track and
   match the four uploaded car poses once per displayed frame. */
EMSCRIPTEN_KEEPALIVE void rnr_camera_reset(void) {
    rnr_views_reset();
}
EMSCRIPTEN_KEEPALIVE int rnr_camera_begin(int wide, int hd, int light) {
    unsigned seats = rnr_render_count();
    if (!seats || seats > 4) return 0;
    const JSV10_2Machine *m = rnr_recomp_render_state(game);
    if (!m) return 0;
    int poses[4];
    for (int i = 0; i < 4; ++i)
        poses[i] = hd || wide ? rnr_render_pose(i) : -1;
    unsigned planet = m->wram[0x299], world = 0;
#ifdef RNR_LIBRARY
    if ((rnr_recomp_settings(game) & 255) == RNR_SERIES_MODE) {
        const RnrRound *round = rnr_series_race(rnr_series_round());
        if (round && round->track == m->wram[0x13bf]) {
            world = round->world;
            planet = rnr_series_planet(world, planet);
        }
    }
#endif
    rnr_views_prepare(m->wram, m->ppu.vram, m->ppu.cgram, poses, seats,
                      wide, hd, light & 31, rnr_frame(), planet, world);
    return (int)seats;
}
EMSCRIPTEN_KEEPALIVE const RnrView *rnr_camera_draw(unsigned car) {
    rnr_hatch_reset();
    if (car >= 4) return NULL;
    const JSV10_2Machine *m = rnr_recomp_render_state(game);
    if (!m) return NULL;
    const uint8_t *settings = rnr_gameplay();
    const uint8_t *armor = settings ? settings + 148 : RNR_TABLE(m->rom, 0x213a);
    unsigned level = m->wram[0xdfe + car];
#ifdef RNR_ROM_AUDIT
    if (!settings && level < 4) rnr_rom_mark(RNR_CAMERA, 0x213a + level, 1);
#endif
    int max_hp = level < 4 ? armor[level] : -1;
#ifdef RNR_LIBRARY
    if (level < 4 && car < rnr_render_count()) {
        unsigned custom = rnr_fleet_hp(rnr_fleet_seat(m->wram,car), level);
        if (!custom) custom = rnr_model_hp(m->wram[0xdf2 + car], level);
        if (custom) max_hp = (int)custom;
    }
#endif
    return rnr_view_draw((int)car, rnr_look_ahead(car), max_hp,
                         (int)rnr_event(6 + car));
}
EMSCRIPTEN_KEEPALIVE double rnr_instructions(void) {
    return (double)rnr_recomp_instruction_count(game);
}
EMSCRIPTEN_KEEPALIVE const int16_t *rnr_pcm(void) {
    return samples;
}
EMSCRIPTEN_KEEPALIVE size_t rnr_read_audio(void) {
    return rnr_recomp_audio_read(game, samples, 8192);
}
EMSCRIPTEN_KEEPALIVE int rnr_save(void) {
#ifdef RNR_NATIVE_ONLY
    if (!rnr_flow_intro(rnr_recomp_ram(game)) || rnr_recomp_current_frame(game) != 1045u) {
        strcpy(error,"Only the native title can be cached. Use a full checkpoint for a game.");
        return 0;
    }
#else
#ifdef RNR_INDEPENDENT
    if (!rnr_flow_active(rnr_recomp_ram(game)))
#endif
        rnr_recomp_require_pixels(game);
#endif
    return rnr_recomp_snapshot_save(game, "/race.scsnap", error, sizeof(error));
}
EMSCRIPTEN_KEEPALIVE int rnr_restore(void) {
#ifdef RNR_NATIVE_ONLY
    if (!rnr_recomp_snapshot_load(game, "/race.scsnap", error, sizeof(error))) return 0;
#endif
    rnr_recomp_release_drivers(game);
#ifdef RNR_INDEPENDENT
    rnr_race_reset();
    rnr_opening_restore(NULL);
    rnr_driver_reset();
    rnr_shop_reset();
    rnr_podium_restore(NULL);
    rnr_review_restore(NULL);
#endif
#ifdef RNR_NATIVE_ONLY
    return 1;
#else
    return rnr_recomp_snapshot_load(game, "/race.scsnap", error, sizeof(error));
#endif
}
