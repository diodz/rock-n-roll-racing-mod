#include "rnr_app_core.h"
#include "rnr_mods.h"
#include "rnr_roster.h"
#ifdef RNR_LIBRARY
#include "rnr_fleet.h"
#endif
#include "v10_2_machine.h"
#if defined(RNR_PHYSICS_NATIVE) || defined(RNR_PHYSICS_CHECK)
#include "../web/rnr_physics_check.h"
#endif

#ifdef __EMSCRIPTEN__
#include "sha256.h"
#ifndef RNR_LIBRARY
#include "sc_static_apu.h"
#define rnr_audio_save sc_static_apu_rollback_save
#define rnr_audio_restore sc_static_apu_rollback_load
#endif
#include "rnr_audio.h"
#ifdef RNR_INDEPENDENT
#include "rnr_race_host.h"
#include "rnr_opening.h"
#include "rnr_flow.h"
#include "rnr_driver_menu.h"
#include "rnr_shop.h"
#include "rnr_podium.h"
#include "rnr_review.h"
#endif
#else
#include <windows.h>
#include <bcrypt.h>
#endif
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define RNR_FRONTEND_AUDIO_FIFO_FRAMES 8192u
#define RNR_AUDIO_PROGRESS_INSTRUCTIONS 16384u

struct RockNRollRacingRecomp {
#ifdef __EMSCRIPTEN__
    int native_race, pixels_pending;
    unsigned native_frames;
#endif
    JSV10_2Machine machine;
    RnrMods mods;
    uint8_t *rom;
    uint32_t *frame_pixels;
    int16_t audio_samples[RNR_FRONTEND_AUDIO_FIFO_FRAMES *
                          RNR_RECOMP_AUDIO_CHANNELS];
    size_t audio_read_index;
    size_t audio_write_index;
    size_t audio_frames;
    uint64_t instruction_count;
    int failed;
    int audio_overflowed;
    uint64_t audio_frames_dropped;
    JSV10_2Stop stop;
    char last_error[512];
#ifdef RNR_LIBRARY
    uint8_t series_digest[32], fleet_digest[32];
    int has_fleet;
    uint8_t opponents[4];
#endif
};

static const uint8_t k_expected_sha256[32] = {
    0x9d,0x72,0x17,0x53,0x30,0x12,0x78,0x32,
    0x5c,0x85,0x1f,0x18,0x43,0xd6,0x69,0xa6,
    0x97,0xae,0xd7,0x57,0xdc,0xf6,0x49,0x5a,
    0x31,0xfc,0x31,0xdd,0xf6,0x64,0xb1,0x82
};

#pragma pack(push, 1)
typedef struct RnrSnapshotHeader {
    char magic[8];
    uint32_t version;
    uint32_t header_size;
    uint32_t machine_size;
    uint32_t apu_size;
    uint8_t rom_sha256[32];
    uint64_t instruction_count;
    uint64_t payload_hash;
} RnrSnapshotHeader;
#pragma pack(pop)

#define RNR_SNAPSHOT_VERSION 1u
#define RNR_PACK_SNAPSHOT_VERSION 2u
/* Only snapshots taken during an unclaimed jet jump need the extra
   header byte. The launcher still owns the selected shortcut limit. */
#define RNR_JET_SNAPSHOT_VERSION 3u

/* Version 2 appends the pack's SHA-256 digest to the original header.
   Art already present in WRAM and VRAM must match the next resource load. */
static unsigned snapshot_header_size(const RockNRollRacingRecomp *instance) {
    return (unsigned)sizeof(RnrSnapshotHeader) + (instance->mods.assets ? 32u : 0u);
}

static uint64_t snapshot_hash_bytes(uint64_t hash, const void *data,
                                    size_t size) {
    const uint8_t *bytes = (const uint8_t *)data;
    size_t index;
    for (index = 0u; index < size; ++index) {
        hash ^= bytes[index];
        hash *= UINT64_C(1099511628211);
    }
    return hash;
}

static void set_error(char *destination, size_t capacity,
                      const char *message) {
    if (!destination || !capacity) return;
    (void)snprintf(destination, capacity, "%s", message ? message : "");
    destination[capacity - 1u] = '\0';
}

static void set_instance_error(RockNRollRacingRecomp *instance,
                               const char *message) {
    if (instance)
        set_error(instance->last_error, sizeof(instance->last_error), message);
}

static int digest_bytes(const uint8_t *bytes, size_t size, uint8_t digest[32]) {
#ifdef __EMSCRIPTEN__
    SHA256_CTX hash;
    sha256_init(&hash);
    sha256_update(&hash, bytes, size);
    sha256_final(&hash, digest);
    return 1;
#else
    BCRYPT_ALG_HANDLE algorithm = NULL;
    BCRYPT_HASH_HANDLE hash = NULL;
    DWORD object_size = 0u;
    DWORD result_size = 0u;
    uint8_t *object = NULL;
    NTSTATUS status;
    int ok = 0;
    status = BCryptOpenAlgorithmProvider(
        &algorithm, BCRYPT_SHA256_ALGORITHM, NULL, 0u);
    if (status < 0) goto done;
    status = BCryptGetProperty(algorithm, BCRYPT_OBJECT_LENGTH,
                               (PUCHAR)&object_size, sizeof(object_size),
                               &result_size, 0u);
    if (status < 0 || !object_size) goto done;
    object = (uint8_t *)malloc(object_size);
    if (!object) goto done;
    status = BCryptCreateHash(algorithm, &hash, object, object_size,
                              NULL, 0u, 0u);
    if (status < 0) goto done;
    status = BCryptHashData(hash, (PUCHAR)bytes, (ULONG)size, 0u);
    if (status < 0) goto done;
    ok = BCryptFinishHash(hash, digest, 32u, 0u) >= 0;
done:
    if (hash) BCryptDestroyHash(hash);
    if (algorithm) BCryptCloseAlgorithmProvider(algorithm, 0u);
    free(object);
    return ok;
#endif
}

#ifdef RNR_LIBRARY
static const uint8_t boot_digest[32] = RNR_LIBRARY_DIGEST;
#define BOOT_SIZE RNR_LIBRARY_SIZE
#else
#define boot_digest k_expected_sha256
#define BOOT_SIZE RNR_RECOMP_ROM_SIZE
#endif

static int supported_rom(const uint8_t *rom, size_t rom_size) {
    uint8_t digest[32];
    return rom && rom_size == BOOT_SIZE &&
        digest_bytes(rom, rom_size, digest) &&
        memcmp(digest, boot_digest, sizeof(digest)) == 0;
}

int rnr_recomp_assets(RockNRollRacingRecomp *instance, const uint8_t *pack,
                      size_t size, char *error, size_t error_capacity) {
    uint8_t digest[32];
    if (!instance || instance->instruction_count || instance->mods.assets) {
        set_error(error, error_capacity, "Load an asset pack before starting the game.");
        return 0;
    }
    if (!pack || size < 12u || size > RNR_PACK_LIMIT || !digest_bytes(pack, size, digest) ||
        !rnr_assets_load(&instance->mods.assets, instance->rom, pack, size, digest)) {
        set_error(error, error_capacity, "Invalid asset pack. Rebuild the pack and try again.");
        return 0;
    }
    set_error(error, error_capacity, "");
    return 1;
}

const char *rnr_recomp_asset_id(const RockNRollRacingRecomp *instance) {
    return instance && instance->mods.assets ? instance->mods.assets->id : NULL;
}

#ifdef __EMSCRIPTEN__
const uint8_t *rnr_recomp_resource(const RockNRollRacingRecomp *instance, unsigned id) {
    if (!instance || !instance->mods.assets || id > RNR_PORTRAIT_LAST) return NULL;
    return instance->mods.assets->resource[id];
}
const uint8_t *rnr_recomp_gameplay(const RockNRollRacingRecomp *instance) {
    return instance && instance->mods.assets ? instance->mods.assets->gameplay : NULL;
}
#else
static int load_asset_file(RockNRollRacingRecomp *instance, char *error, size_t capacity) {
    const wchar_t *path = _wgetenv(L"RNR_ASSET_PACK");
    FILE *file = NULL;
    uint8_t *bytes = NULL;
    long size;
    int ok = 0;
    if (!path || !path[0]) return 1;
    set_error(error, capacity, "Cannot read the requested local asset pack.");
    if (path[1] != L':' || (path[2] != L'\\' && path[2] != L'/')) return 0;
    file = _wfopen(path, L"rb");
    if (!file) return 0;
    if (fseek(file, 0, SEEK_END) || (size = ftell(file)) < 12 ||
        size > (long)RNR_PACK_LIMIT || fseek(file, 0, SEEK_SET)) goto done;
    bytes = (uint8_t *)malloc((size_t)size);
    if (!bytes || fread(bytes, 1u, (size_t)size, file) != (size_t)size || fgetc(file) != EOF)
        goto done;
    ok = rnr_recomp_assets(instance, bytes, (size_t)size, error, capacity);
done:
    fclose(file);
    free(bytes);
    return ok;
}
#endif

static void audio_sink(void *context, int16_t left, int16_t right) {
#if defined(RNR_FAMILY) && defined(RNR_LIBRARY)
    rnr_audio_sample(left, right);
#endif
#ifdef RNR_INDEPENDENT
    rnr_race_mix(&left,&right);
    rnr_podium_mix(&left,&right);
#endif
    RockNRollRacingRecomp *instance = (RockNRollRacingRecomp *)context;
    size_t index;
    if (!instance || instance->failed) return;
#ifdef RNR_INDEPENDENT
    if (rnr_flow_active(instance->machine.wram) && !rnr_running())
        rnr_flow_mix(instance->machine.wram,&left,&right);
#endif
    if (instance->audio_frames == RNR_FRONTEND_AUDIO_FIFO_FRAMES) {
        instance->audio_read_index =
            (instance->audio_read_index + 1u) %
            RNR_FRONTEND_AUDIO_FIFO_FRAMES;
        instance->audio_frames--;
        instance->audio_frames_dropped++;
        instance->audio_overflowed = 1;
    }
    index = instance->audio_write_index * RNR_RECOMP_AUDIO_CHANNELS;
    instance->audio_samples[index] = left;
    instance->audio_samples[index + 1u] = right;
    instance->audio_write_index =
        (instance->audio_write_index + 1u) %
        RNR_FRONTEND_AUDIO_FIFO_FRAMES;
    instance->audio_frames++;
}

static void format_stop(RockNRollRacingRecomp *instance) {
    const JSV10_2Stop *stop = &instance->stop;
    (void)snprintf(
        instance->last_error, sizeof(instance->last_error),
        "Static core stopped fail-closed: reason %u at %02X:%04X, "
        "frame %llu, scanline %u, hclock %u, master clock %llu; "
        "source context %08X, observed context %08X, SMP PC %04X.",
        (unsigned)stop->reason,
        (unsigned)((stop->address >> 16) & 0xffu),
        (unsigned)(stop->address & 0xffffu),
        (unsigned long long)instance->machine.scheduler.frame_number,
        (unsigned)stop->scanline, (unsigned)stop->hclock,
        (unsigned long long)stop->master_clock,
        (unsigned)stop->source_key, (unsigned)stop->observed_key,
        (unsigned)stop->smp_pc);
    instance->last_error[sizeof(instance->last_error) - 1u] = '\0';
}

#ifndef __EMSCRIPTEN__
/* Same hand-drawn 2 as the browser, stroked from the outer edge inward.
   The gold underline and its orange borders move and fade with the sign.
   Only the converted display changes, never the emulated framebuffer. */
static void title_number(uint32_t *pixels) {
    static const uint8_t path[][2] = {
        {13,13},{15,9},{19,5},{25,3},{29,3},{32,4},{34,7},{34,12},
        {30,17},{24,21},{13,29},{8,33},{5,37},{16,36},{30,37}
    };
    enum { W = RNR_RECOMP_FRAME_WIDTH, H = RNR_RECOMP_FRAME_HEIGHT };
    for (int row = 1; row < H-1; ++row) {
        const uint32_t *line = pixels + row*W;
        uint32_t gold = line[140], edge = line[140-W], light = (gold>>16)&255;
        if (!light || (gold&65535) != light*256 || edge != line[140+W] ||
            (edge&0xff00ff) != light*65536 || ((edge>>8)&255) >= light ||
            line[90-W] != edge || line[200-W] != edge) continue;
        const uint32_t ink[] = {gold, edge, 0xff000000u | (light<<16), 0xff000000u};
        for (int r = 3; r >= 0; --r) {
            for (unsigned i = 1; i < sizeof path/sizeof path[0]; ++i) {
                int x = path[i-1][0], y = path[i-1][1];
                int dx = path[i][0]-x, dy = path[i][1]-y;
                int n = abs(dx) > abs(dy) ? abs(dx) : abs(dy);
                for (int t = 0; t <= n; ++t) {
                    int cx = 211 + (x*n+dx*t+n/2)/n, cy = row-37 + (y*n+dy*t+n/2)/n;
                    for (int j = -r; j <= r; ++j) {
                        if (cy+j < 0 || cy+j >= H) continue;
                        for (int k = -r; k <= r; ++k)
                            if (j*j+k*k <= r*r+1) pixels[(cy+j)*W+cx+k] = ink[r];
                    }
                }
            }
        }
        return;
    }
}
#endif

static void convert_frame(RockNRollRacingRecomp *instance) {
    size_t index;
    for (index = 0u;
         index < RNR_RECOMP_FRAME_WIDTH * RNR_RECOMP_FRAME_HEIGHT;
         ++index) {
        uint16_t color = (uint16_t)(
            instance->machine.published_framebuffer[index * 2u] |
            ((uint16_t)instance->machine.published_framebuffer[index * 2u + 1u]
             << 8));
        uint32_t red5 = color & 31u;
        uint32_t green5 = (color >> 5) & 31u;
        uint32_t blue5 = (color >> 10) & 31u;
        uint32_t red = (red5 << 3) | (red5 >> 2);
        uint32_t green = (green5 << 3) | (green5 >> 2);
        uint32_t blue = (blue5 << 3) | (blue5 >> 2);
        instance->frame_pixels[index] =
            UINT32_C(0xff000000) | (red << 16) | (green << 8) | blue;
    }
#ifndef __EMSCRIPTEN__
    title_number(instance->frame_pixels);
#endif
}

#ifdef __EMSCRIPTEN__
void rnr_recomp_native_race(RockNRollRacingRecomp *instance, int enabled) {
    if (instance) instance->native_race = enabled;
}

unsigned rnr_recomp_native_frames(const RockNRollRacingRecomp *instance) {
    return instance ? instance->native_frames : 0;
}

#ifndef RNR_NATIVE_ONLY
void rnr_recomp_require_pixels(RockNRollRacingRecomp *instance) {
    if (!instance || !instance->pixels_pending) return;
    js_v10_2_ppu_flush_rows(&instance->machine.ppu);
    convert_frame(instance);
    instance->pixels_pending = 0;
}
#endif

static void begin_video_frame(RockNRollRacingRecomp *instance, int defer) {
    instance->pixels_pending = 0;
#ifndef RNR_NATIVE_ONLY
    js_v10_2_ppu_defer(defer);
#else
    (void)defer;
#endif
}
#endif

static int cold_power_on(RockNRollRacingRecomp *instance) {
#ifdef RNR_INDEPENDENT
    rnr_race_reset();
    rnr_opening_restore(NULL);
    rnr_driver_reset();
    rnr_shop_reset();
    rnr_podium_restore(NULL);
    rnr_review_restore(NULL);
#endif
#ifdef RNR_PHYSICS_CHECK
    rnr_physics_reset();
#endif
#ifdef __EMSCRIPTEN__
    begin_video_frame(instance, 0);
#endif
#if defined(RNR_FAMILY) && defined(RNR_LIBRARY)
    rnr_audio_reset();
#endif
    js_v10_2_stop_clear(&instance->stop);
    if (!js_v10_2_power_on(&instance->machine, instance->rom,
                           RNR_RECOMP_ROM_SIZE, NULL)) {
        set_instance_error(instance,
            "The Rock n' Roll Racing static core could not power on.");
        return 0;
    }
    js_v10_2_apu_set_sink(audio_sink, instance);
    return 1;
}

int rnr_recomp_create(RockNRollRacingRecomp **out_instance,
                         const uint8_t *rom, size_t rom_size,
                         char *error, size_t error_capacity) {
    RockNRollRacingRecomp *instance;
    if (out_instance) *out_instance = NULL;
    if (!out_instance || !rom || rom_size != BOOT_SIZE) {
#ifdef RNR_LIBRARY
        set_error(error, error_capacity, "Expected a verified game library.");
#else
        set_error(error, error_capacity,
            "Select the exact supported 1 MiB Rock n' Roll Racing USA ROM.");
#endif
        return 0;
    }
    if (!supported_rom(rom, rom_size)) {
#ifdef RNR_LIBRARY
        set_error(error, error_capacity, "Game library SHA-256 mismatch.");
        return 0;
    }
    if (!rnr_library_init(rom)) {
        set_error(error, error_capacity, "Invalid game library directory.");
#else
        set_error(error, error_capacity,
            "The selected ROM is not the supported Rock n' Roll Racing "
            "(USA) revision (SHA-256 mismatch).");
#endif
        return 0;
    }
    instance = (RockNRollRacingRecomp *)calloc(1u, sizeof(*instance));
    if (!instance) {
        set_error(error, error_capacity, "Out of memory creating the static core.");
        return 0;
    }
    instance->rom = (uint8_t *)malloc(rom_size);
    instance->frame_pixels = (uint32_t *)calloc(
        RNR_RECOMP_FRAME_WIDTH * RNR_RECOMP_FRAME_HEIGHT,
        sizeof(uint32_t));
    if (!instance->rom || !instance->frame_pixels) {
        set_error(error, error_capacity, "Out of memory creating the static core.");
        rnr_recomp_destroy(instance);
        return 0;
    }
    memcpy(instance->rom, rom, rom_size);
#ifndef __EMSCRIPTEN__
    if (!load_asset_file(instance, error, error_capacity)) {
        rnr_recomp_destroy(instance);
        return 0;
    }
#endif
    if (!cold_power_on(instance)) {
        set_error(error, error_capacity, instance->last_error);
        rnr_recomp_destroy(instance);
        return 0;
    }
    set_instance_error(instance, "");
#ifdef RNR_LIBRARY
    rnr_series_set(NULL, 0, NULL, NULL);
    rnr_fleet_set(NULL, 0);
#endif
    *out_instance = instance;
    return 1;
}

void rnr_recomp_destroy(RockNRollRacingRecomp *instance) {
    if (!instance) return;
    js_v10_2_apu_set_sink(NULL, NULL);
    js_v10_2_shutdown(&instance->machine);
    free(instance->mods.assets);
    free(instance->frame_pixels);
    free(instance->rom);
    free(instance);
}

int rnr_recomp_reset(RockNRollRacingRecomp *instance,
                        char *error, size_t error_capacity) {
    if (!instance || !instance->rom) {
        set_error(error, error_capacity,
                  "A loaded Rock n' Roll Racing core is required.");
        return 0;
    }
    js_v10_2_apu_set_sink(NULL, NULL);
    js_v10_2_shutdown(&instance->machine);
    memset(&instance->machine, 0, sizeof(instance->machine));
    memset(instance->mods.pickup, 0, sizeof(instance->mods.pickup));
    instance->mods.jet_active = 0;
#ifdef RNR_LIBRARY
    instance->mods.series_round = instance->mods.series_busy = 0;
#endif
    instance->audio_read_index = 0u;
    instance->audio_write_index = 0u;
    instance->audio_frames = 0u;
    instance->instruction_count = 0u;
    instance->failed = 0;
    instance->audio_overflowed = 0;
    instance->audio_frames_dropped = 0u;
    memset(instance->frame_pixels, 0,
           RNR_RECOMP_FRAME_WIDTH * RNR_RECOMP_FRAME_HEIGHT *
           sizeof(*instance->frame_pixels));
    set_instance_error(instance, "");
    if (!cold_power_on(instance)) {
        set_error(error, error_capacity, instance->last_error);
        return 0;
    }
    return 1;
}

int rnr_recomp_set_mods(RockNRollRacingRecomp *instance, int circuit,
                        int speed_percent) {
    return instance && rnr_mods_set(&instance->mods, circuit, speed_percent);
}

int rnr_recomp_set_race(RockNRollRacingRecomp *instance, int circuit,
                        int speed_percent, int jet_skips) {
    if (!instance || !rnr_mods_set_race(&instance->mods,circuit,speed_percent,jet_skips)) return 0;
#ifdef RNR_INDEPENDENT
    rnr_race_options(&instance->mods,instance->opponents);
#endif
    return 1;
}

#ifdef __EMSCRIPTEN__
int rnr_recomp_drivers(RockNRollRacingRecomp *instance, int seats,
                       uint16_t p3, uint16_t p4) {
#ifdef RNR_INDEPENDENT
    if (instance && (rnr_results_active() || rnr_review_active() || rnr_launch_active() ||
                     rnr_wheel_active(instance->machine.wram))) {
        /* The compatibility race drops Start on extra controllers.
           Keep it for native results and division reviews. */
        if (seats < 2 || seats > 4) return 0;
        instance->mods.pad[0] = seats >= 3 ? p3 : 0;
        instance->mods.pad[1] = seats >= 4 ? p4 : 0;
        return 1;
    }
    if (instance && rnr_running()) {
        if (seats < 2 || seats > 4) return 0;
        if (seats != (instance->mods.seats ? instance->mods.seats : 2)) {
            instance->mods.seats = seats == 2 ? 0 : (uint8_t)seats;
            rnr_race_seats(seats);
        }
        instance->mods.pad[0] = p3;
        instance->mods.pad[1] = p4;
        return 1;
    }
#endif
    return instance && rnr_mods_set_drivers(&instance->mods, seats, p3, p4);
}

void rnr_recomp_release_drivers(RockNRollRacingRecomp *instance) {
    if (instance) rnr_mods_release_drivers(&instance->mods);
}

int rnr_recomp_profile(RockNRollRacingRecomp *instance, int car, int hero,
                       int model, unsigned upgrades) {
    return instance && rnr_mods_set_profile(&instance->mods, car, hero, model, upgrades);
}

int rnr_recomp_points(RockNRollRacingRecomp *instance, int p3, int p4) {
    return instance && rnr_mods_set_points(&instance->mods, p3, p4);
}

uint32_t rnr_recomp_event(const RockNRollRacingRecomp *instance, unsigned event) {
    if (!instance) return 0;
    switch (event) {
    case 0: return instance->mods.career_requests;
    case 1: return instance->mods.race_requests;
    case 2: case 3: return instance->mods.bonus[event-2];
    case 4: return instance->mods.division_resets;
    case 5: return instance->mods.trophy_requests;
    case 6: case 7: case 8: case 9:
#ifdef RNR_INDEPENDENT
        if (rnr_running()) {
            const RnrRaceCar *c = &rnr_running_race()->cars[event-6];
            return c->pickup_time ? c->pickup : 0;
        }
#endif
        return instance->mods.pickup[event-6].ticks ? instance->mods.pickup[event-6].tile : 0;
    default: return 0;
    }
}

unsigned rnr_recomp_roster(const RockNRollRacingRecomp *instance) {
    return rnr_roster_size(&instance->mods);
}

int rnr_recomp_voice_driver(const RockNRollRacingRecomp *instance, uint8_t voice) {
    unsigned count = rnr_recomp_roster(instance);
    for (unsigned id = 0; id < count; ++id)
        if (rnr_voice(&instance->machine, id) == voice) return (int)id;
    return -1;
}

unsigned rnr_recomp_settings(const RockNRollRacingRecomp *instance) {
    unsigned speed = instance->mods.speed_percent;
    return (unsigned)instance->mods.jet_skips << 16 | (speed ? speed : 100u) << 8 | instance->mods.circuit;
}

#ifdef RNR_LIBRARY
#if defined(RNR_PHYSICS_NATIVE) || defined(RNR_PHYSICS_CHECK)
int rnr_recomp_opponents(RockNRollRacingRecomp *instance, const unsigned choices[4]) {
    if (!instance || !choices) return 0;
    for (unsigned i = 0; i < 4; ++i) if (choices[i] > 9) return 0;
    for (unsigned i = 0; i < 4; ++i) instance->opponents[i] = (uint8_t)choices[i];
#ifdef RNR_INDEPENDENT
    rnr_race_options(&instance->mods,instance->opponents);
#endif
    return 1;
}
#endif

int rnr_recomp_fleet(RockNRollRacingRecomp *instance, const uint8_t *data, size_t size) {
    if (!instance || !rnr_fleet_set(data, size)) return 0;
    instance->has_fleet = size != 0;
    if (size) digest_bytes(data, size, instance->fleet_digest);
    return 1;
}

int rnr_recomp_series(RockNRollRacingRecomp *instance, const uint8_t *data, size_t size) {
    if (!instance || !rnr_series_set(data, size, instance->rom, rnr_track_check_course)) return 0;
    if (size) {
        digest_bytes(data, size, instance->series_digest);
    } else {
        memset(instance->series_digest, 0, sizeof instance->series_digest);
        if (instance->mods.circuit == RNR_SERIES_MODE) instance->mods.circuit = 0;
    }
    return 1;
}

int rnr_recomp_series_round(const RockNRollRacingRecomp *instance) {
    if (!instance || instance->mods.circuit != RNR_SERIES_MODE) return -1;
    return rnr_series_index(instance->mods.series_round);
}

int rnr_recomp_series_busy(const RockNRollRacingRecomp *instance) {
    if (!instance) return 0;
    const uint8_t *r = instance->machine.wram;
    return instance->mods.series_busy || (r[0x328] == 1 && rnr_roster_career(r));
}

int rnr_recomp_series_restart(RockNRollRacingRecomp *instance) {
    if (!instance || rnr_recomp_series_busy(instance)) return 0;
    instance->mods.series_round = 0;
    return 1;
}
#endif

uint8_t *rnr_recomp_ram(RockNRollRacingRecomp *instance) {
    return instance ? instance->machine.wram : NULL;
}

uint8_t *rnr_recomp_menu(RockNRollRacingRecomp *instance) {
    return instance ? (uint8_t *)&instance->mods.menus : NULL;
}

const JSV10_2Machine *rnr_recomp_race(const RockNRollRacingRecomp *instance) {
#ifdef RNR_INDEPENDENT
    if (instance && rnr_running()) return rnr_projection(&instance->machine);
#endif
    if (!instance || !rnr_mods_race_active(&instance->mods, &instance->machine))
        return NULL;
    return &instance->machine;
}

const JSV10_2Machine *rnr_recomp_render_state(const RockNRollRacingRecomp *instance) {
    /* Preserve read access for existing multiplayer diagnostics while paused. */
    const JSV10_2Machine *race = rnr_recomp_race(instance);
    if (race) return race;
    return rnr_recomp_render_count(instance) ? &instance->machine : NULL;
}
#endif

unsigned rnr_recomp_render_count(const RockNRollRacingRecomp *instance) {
    const uint8_t *ram;
    if (!instance) return 0;
#ifdef RNR_INDEPENDENT
    if (rnr_running()) return rnr_running_race()->humans;
#endif
    ram = instance->machine.wram;
    if (ram[0x355] == 0x20 || ram[0x328] != 1 || !rnr_roster_career(ram)) return 0;
    /* Continuing a one-player career on pad two still drives car zero. */
    if (ram[0xbff] == 1) return ram[0xe25] ? 0u : 1u;
    if (!rnr_mods_race_active(&instance->mods, &instance->machine)) return 0;
    return instance->mods.seats ? instance->mods.seats : 2u;
}

/* Apply after combining physical holds and taps, including on replay. */
void rnr_recomp_auto_gas(const RockNRollRacingRecomp *instance,
                         unsigned enabled, uint16_t *pads, unsigned seats) {
    if (!enabled || !instance) return;
#ifdef RNR_INDEPENDENT
    const RnrRunning *run = rnr_running();
    if (run) {
        if (run->race.paused || rnr_flow_demo(instance->machine.wram)) return;
        for (unsigned i = 0; i < run->race.humans; ++i) {
            unsigned pad = i + (run->routing & 1);
            if (pad >= seats || !(enabled & (1u << pad))) continue;
            if (run->race.cars[i].laps) pads[pad] ^= RNR_INPUT_B;
            else pads[pad] &= (uint16_t)~RNR_INPUT_B;
        }
        return;
    }
#endif
    const uint8_t *ram = instance->machine.wram;
    unsigned count;
    if (ram[0x31c]) {
        /* Versus runs the same race loop without the career cameras. */
        if (ram[0x328] != 1 || ram[0x355] == 0x20 || ram[0x255] || ram[0xf0e] ||
            ram[0xbff] > 2) return;
        count = ram[0xbff];
    } else count = rnr_recomp_render_count(instance);
    for (unsigned car = 0; car < count && car < seats; ++car) {
        unsigned pad = count == 1 && ram[0x33b] ? 1 : car;
        if (pad >= seats || !(enabled & (1u << pad))) continue;
        if (ram[0x31c] && ram[0xe25 + car]) continue;
        /* A delayed coast press must not become gas after the finish. */
        if (ram[0xef1 + car]) pads[pad] ^= RNR_INPUT_B;
        else pads[pad] &= (uint16_t)~RNR_INPUT_B;
    }
}

static uint16_t normalize_pad(uint16_t input_mask) {
    /* Authentic pads cannot assert opposing directions. Mesen and bsnes both
       neutralize these pairs at the controller boundary, so do the same here
       while leaving the frontend's physical-key latch truthful. */
    if ((input_mask & (RNR_INPUT_UP | RNR_INPUT_DOWN)) ==
        (RNR_INPUT_UP | RNR_INPUT_DOWN))
        input_mask &= (uint16_t)~(RNR_INPUT_UP | RNR_INPUT_DOWN);
    if ((input_mask & (RNR_INPUT_LEFT | RNR_INPUT_RIGHT)) ==
        (RNR_INPUT_LEFT | RNR_INPUT_RIGHT))
        input_mask &= (uint16_t)~(RNR_INPUT_LEFT | RNR_INPUT_RIGHT);
    return input_mask;
}

static int advance_frames(RockNRollRacingRecomp *instance, uint16_t input_mask,
                          uint16_t player2, uint32_t frame_count, int render_output,
                          RockNRollRacingRecompAudioProgressCallback audio_progress,
                          void *audio_progress_opaque,
                          RockNRollRacingRecompFrameResult *result) {
    uint32_t start;
    uint32_t frame;
    if (!instance || instance->failed) return 0;
    input_mask = normalize_pad(input_mask);
    player2 = normalize_pad(player2);
    start = (uint32_t)js_v10_2_frame_sequence(&instance->machine);
    if (result) memset(result, 0, sizeof(*result));
    for (frame = 0u; frame < frame_count; ++frame) {
        uint64_t sequence = js_v10_2_frame_sequence(&instance->machine);
#ifndef RNR_NATIVE_ONLY
        uint32_t watchdog = 0u;
#endif
#ifdef RNR_INDEPENDENT
        if (rnr_flow_active(instance->machine.wram) || (!sequence && rnr_flow_enabled())) {
            uint16_t pads[] = {input_mask,player2,normalize_pad(instance->mods.pad[0]),
                              normalize_pad(instance->mods.pad[1])};
            /* Cache only continuous racing. Direct song uploads at scene
               boundaries must always execute, even in a muted replay. */
            int racing = rnr_running() && rnr_running_race()->phase != RACE_PODIUM &&
                         !rnr_flow_demo(instance->machine.wram);
#ifdef RNR_FAMILY
            if (racing) rnr_audio_begin(&instance->machine.apu,sequence,!render_output);
#endif
            int ok = rnr_flow_tick(&instance->machine,&instance->mods,instance->opponents,pads);
#ifdef RNR_FAMILY
            if (racing) ok &= rnr_audio_end(&instance->machine.apu,audio_sink,instance);
#endif
            if (!ok) {
                instance->failed = 1;
                set_instance_error(instance,"Unable to advance the native game scene.");
                return 0;
            }
            if (render_output) ++instance->native_frames;
            continue;
        }
#endif
#ifdef RNR_NATIVE_ONLY
        set_instance_error(instance,"This game needs the compatibility engine.");
        return 0;
#else
#ifdef RNR_INDEPENDENT
        if (rnr_running() && rnr_running_race()->phase == RACE_PODIUM) {
            if (!rnr_race_close(&instance->machine,&instance->mods)) return 0;
            input_mask = player2 = 0;
        }
        int opening = rnr_opening_input(&instance->machine,&input_mask,&player2);
        int selecting = rnr_driver_entering(instance->machine.wram);
        int action = rnr_driver_input(&instance->machine,&instance->mods,&input_mask,&player2);
        int shopping = rnr_shop_entering(instance->machine.wram);
        int shop = rnr_shop_input(&instance->machine,&instance->mods,&input_mask,&player2);
        int arriving = rnr_podium_entering(instance->machine.wram);
        int results = rnr_podium_input(&instance->machine,&instance->mods,&input_mask,&player2);
        int reviewing = rnr_review_entering(instance->machine.wram);
        int review = rnr_review_input(&instance->machine,&instance->mods,&input_mask,&player2);
        if (opening || rnr_running() || action != DRIVER_BRIDGE || shop || results || review) {
#ifdef RNR_FAMILY
            rnr_audio_begin(&instance->machine.apu,sequence,!render_output);
#endif
            int ok;
            if (opening) {
                ok = rnr_menu_tick(&instance->machine,opening-1);
            } else if (review) {
                ok = rnr_review_advance(&instance->machine,review);
            } else if (results) {
                ok = rnr_podium_advance(&instance->machine);
            } else if (shop) {
                ok = rnr_shop_advance(&instance->machine,shop);
            } else if (action != DRIVER_BRIDGE) {
                ok = rnr_driver_advance(&instance->machine,action);
            } else {
                uint16_t pads[] = {input_mask,player2,normalize_pad(instance->mods.pad[0]),
                                   normalize_pad(instance->mods.pad[1])};
                ok = rnr_race_advance(&instance->machine,pads);
            }
#ifdef RNR_FAMILY
            ok &= rnr_audio_end(&instance->machine.apu,audio_sink,instance);
#endif
            if (!ok) {
                instance->failed = 1;
                set_instance_error(instance,"Unable to advance game audio.");
                return 0;
            }
            if (render_output) ++instance->native_frames;
            continue;
        }
        int enter = rnr_independent_enabled() && !rnr_grid_eligible(instance->machine.wram);
#endif
#ifdef __EMSCRIPTEN__
        /* Race views read terrain and objects directly. A transition back
           to a menu can demand Classic pixels after the tick completes. */
        int defer = render_output && instance->native_race && rnr_recomp_render_count(instance);
        begin_video_frame(instance, defer);
#endif
        js_v10_2_set_controller_state(&instance->machine, 0u, input_mask);
        js_v10_2_set_controller_state(&instance->machine, 1u, player2);
#if defined(RNR_FAMILY) && defined(RNR_LIBRARY)
        rnr_audio_begin(&instance->machine.apu, sequence, !render_output);
#endif
        while (js_v10_2_frame_sequence(&instance->machine) == sequence) {
#if defined(RNR_LIBRARY) && defined(__EMSCRIPTEN__)
            /* These hook-free spans end before an ordinary step. Reserve
               room for the longest span (11 instructions) and that step. */
            if (instance->machine.cpu.pbr == 0x80u && !audio_progress && watchdog < 4999989u) {
                switch (instance->machine.cpu.pc) {
#ifdef RNR_PHYSICS_NATIVE
                case 0x9d63: {
                    unsigned advanced = js_v10_2_elevation_shift(&instance->machine);
#ifdef RNR_PHYSICS_CHECK
                    rnr_elevation_count_shift(advanced);
#endif
                    instance->instruction_count += advanced;
                    watchdog += advanced;
                    break;
                }
                case 0xe418: case 0xe441: {
                    unsigned advanced = js_v10_2_vehicle_shift(&instance->machine);
#ifdef RNR_PHYSICS_CHECK
                    rnr_physics_count_shift(advanced);
#endif
                    instance->instruction_count += advanced;
                    watchdog += advanced;
                    break;
                }
#endif
                case 0xbd06: case 0xf9f6: case 0xfa00: case 0xfa31: {
                    unsigned advanced = js_v10_2_sound_poll(&instance->machine);
                    instance->instruction_count += advanced;
                    watchdog += advanced;
                    break;
                }
                }
            }
#ifdef RNR_PHYSICS_NATIVE
            else if (instance->machine.cpu.pbr == 0x81u && !audio_progress && watchdog < 4999989u) {
                unsigned advanced = rnr_physics_object_step(&instance->machine);
                instance->instruction_count += advanced;
                watchdog += advanced;
            }
#endif
#endif
            rnr_mods_before_step(&instance->mods, &instance->machine);
#ifdef RNR_INDEPENDENT
            const JSCPU *cpu = &instance->machine.cpu;
            if (cpu->pbr == 0x80 && cpu->pc == 0xa3f2) rnr_opening_step(&instance->machine);
            if ((cpu->pbr == 0x81 && cpu->pc >= 0xc67d && cpu->pc <= 0xc96b) ||
                (cpu->pbr == 0x80 && cpu->pc == 0xa3f2))
                rnr_review_step(&instance->machine,&instance->mods);
            if (((cpu->pbr == 0x81 && cpu->pc >= 0xc690) ||
                 (cpu->pbr == 0x80 && cpu->pc == 0x80c7)) &&
                !rnr_podium_step(&instance->machine,&instance->mods)) {
                instance->failed = 1;
                set_instance_error(instance,"Invalid career race result.");
                return 0;
            }
#endif
#if defined(RNR_PHYSICS_NATIVE) || defined(RNR_PHYSICS_CHECK)
            rnr_physics_before_step(&instance->machine, &instance->mods, instance->opponents);
#endif
            JSExecResult execution =
                js_v10_2_step(&instance->machine, &instance->stop);
            if (execution == JS_EXEC_STOP) {
                instance->failed = 1;
                format_stop(instance);
                return 0;
            }
            instance->instruction_count++;
            if (render_output && audio_progress &&
                (watchdog % RNR_AUDIO_PROGRESS_INSTRUCTIONS) == 0u)
                audio_progress(instance, audio_progress_opaque);
#if defined(RNR_LIBRARY) && defined(__EMSCRIPTEN__)
            /* A taken -5 branch leaves its displacement on the bus. */
            if (instance->machine.open_bus == 0xfbu && !audio_progress) {
                unsigned repeated = js_v10_2_repeat_wait(&instance->machine, 4999999u - watchdog);
                instance->instruction_count += repeated;
                watchdog += repeated;
            }
#endif
            if (++watchdog >= 5000000u) {
                instance->failed = 1;
                set_instance_error(instance,
                    "Static core did not reach the next video frame before "
                    "the fail-closed watchdog limit.");
                return 0;
            }
        }
#if defined(RNR_FAMILY) && defined(RNR_LIBRARY)
        if (!rnr_audio_end(&instance->machine.apu, audio_sink, instance)) {
            instance->failed = 1;
            set_instance_error(instance, "Audio replay diverged.");
            return 0;
        }
#endif
#ifdef __EMSCRIPTEN__
        if (defer && js_v10_2_ppu_deferred()) {
            instance->pixels_pending = 1;
            ++instance->native_frames;
        } else
#endif
        if (render_output) convert_frame(instance);
        js_v10_2_frame_acknowledge(&instance->machine);
#ifdef RNR_INDEPENDENT
        const uint8_t *ram = instance->machine.wram;
        rnr_review_transition(&instance->machine,&instance->mods,reviewing);
        rnr_podium_transition(&instance->machine,&instance->mods,arriving);
        rnr_shop_transition(&instance->machine,&instance->mods,shopping,input_mask,player2);
        rnr_driver_transition(&instance->machine,&instance->mods,selecting,input_mask,player2);
        if (enter && rnr_grid_eligible(ram) && ram[0xbef] && !ram[0xbeb] &&
            !rnr_race_open(&instance->machine,&instance->mods,instance->opponents,
                           ram[0x31c] ? ram[0xbff] : rnr_recomp_render_count(instance))) {
            set_instance_error(instance,"Unable to prepare independent race grid.");
            instance->failed = 1;
            return 0;
        }
#endif
#endif /* !RNR_NATIVE_ONLY */
    }
    if (result) {
        result->route_continued = 1u;
        result->frame_rendered = render_output ? 1u : 0u;
        result->input_mask = input_mask;
        result->start_frame = start;
        result->end_frame =
            (uint32_t)js_v10_2_frame_sequence(&instance->machine);
    }
    return 1;
}

int rnr_recomp_advance(RockNRollRacingRecomp *instance, uint16_t input_mask,
                          uint32_t frame_count,
                          RockNRollRacingRecompFrameResult *result) {
    return rnr_recomp_advance_two_player(instance, input_mask, 0u, frame_count, result);
}

int rnr_recomp_advance_two_player(
    RockNRollRacingRecomp *instance, uint16_t player1, uint16_t player2,
    uint32_t frame_count, RockNRollRacingRecompFrameResult *result) {
    return advance_frames(instance, player1, player2, frame_count, 1,
                          NULL, NULL, result);
}

int rnr_recomp_advance_two_player_streamed(
    RockNRollRacingRecomp *instance, uint16_t player1, uint16_t player2,
    uint32_t frame_count, RockNRollRacingRecompAudioProgressCallback audio_progress,
    void *opaque, RockNRollRacingRecompFrameResult *result) {
    return advance_frames(instance, player1, player2, frame_count, 1,
                          audio_progress, opaque, result);
}

int rnr_recomp_advance_streamed(
    RockNRollRacingRecomp *instance, uint16_t input_mask, uint32_t frame_count,
    RockNRollRacingRecompAudioProgressCallback audio_progress, void *opaque,
    RockNRollRacingRecompFrameResult *result) {
    return advance_frames(instance, input_mask, 0u, frame_count, 1,
                          audio_progress, opaque, result);
}

int rnr_recomp_advance_headless(RockNRollRacingRecomp *instance,
                                   uint16_t input_mask,
                                   uint32_t frame_count,
                                   RockNRollRacingRecompFrameResult *result) {
    return advance_frames(instance, input_mask, 0u, frame_count, 0,
                          NULL, NULL, result);
}

#ifdef __EMSCRIPTEN__
const uint8_t *rnr_recomp_rom(const RockNRollRacingRecomp *instance) {
    return instance ? instance->rom : NULL;
}

int rnr_recomp_replay(RockNRollRacingRecomp *instance, uint16_t p1, uint16_t p2) {
#ifdef RNR_NATIVE_ONLY
    return advance_frames(instance, p1, p2, 1, 0, NULL, NULL, NULL);
#else
    int ok;
    js_v10_2_ppu_skip_pixels(1);
    ok = advance_frames(instance, p1, p2, 1, 0, NULL, NULL, NULL);
    js_v10_2_ppu_skip_pixels(0);
    return ok;
#endif
}

/* Worker-private slots at the end of a frame, after draining PCM. Sources
   are the live ring, authenticated family cache and local quicksave. Never
   read these bytes from a peer or portable save. The final tick of a replay
   must use normal advance to refresh the display. */
typedef struct RnrRollback {
    uint32_t check;
    uint32_t version;
    uint64_t instructions;
    uint8_t pack[32];
    RnrMods mods;
} RnrRollback;

/* Payload after RnrRollback: machine up to the first framebuffer, PPU
   counters and APU, machine tail, then the external SMP/DSP state. */
#define PPU_PIXELS (offsetof(JSV10_2Machine, ppu) + offsetof(JSV10_2Ppu, framebuffer))
#define PPU_END (offsetof(JSV10_2Machine, ppu) + offsetof(JSV10_2Ppu, frame_count))
#define PPU_TAIL (offsetof(JSV10_2Machine, published_framebuffer) - PPU_END)
#define MACHINE_END offsetof(JSV10_2Machine, frame_sequence)
#define MACHINE_TAIL (sizeof(JSV10_2Machine) - MACHINE_END)
#define APU_OFFSET (sizeof(RnrRollback) + PPU_PIXELS + PPU_TAIL + MACHINE_TAIL)

static int valid_machine_prefix(const uint8_t *prefix, uint64_t *master) {
    JSV10_2Scheduler scheduler;
    JSV10_2DmaController dma;
    size_t rom_size;
    uintptr_t rom, plan;
    memcpy(&scheduler, prefix + offsetof(JSV10_2Machine, scheduler), sizeof(scheduler));
    memcpy(&dma, prefix + offsetof(JSV10_2Machine, dma), sizeof(dma));
    memcpy(&rom_size, prefix + offsetof(JSV10_2Machine, rom_size), sizeof(rom_size));
    memcpy(&rom, prefix + offsetof(JSV10_2Machine, rom), sizeof(rom));
    memcpy(&plan, prefix + offsetof(JSV10_2Machine, timing.plan), sizeof(plan));
    if (rom || plan || scheduler.owner || rom_size != RNR_RECOMP_ROM_SIZE ||
        scheduler.scanline > 262u || scheduler.hclock >= JSV10_2_NORMAL_SCANLINE_CLOCKS ||
        (scheduler.hclock & 1u) || scheduler.next_primary_event > JSV10_2_EVENT_END_SCANLINE ||
        scheduler.cpu_stop > JSV10_2_CPU_STP || scheduler.dma_request > JSV10_2_DMA_HDMA_LINE ||
        scheduler.dma_rendezvous_ready > JSV10_2_DMA_HDMA_LINE) return 0;
    for (unsigned i = 0; i < 8; ++i)
        if (dma.channel[i].transfer_mode > 7) return 0;
    *master = scheduler.master_clock;
    return 1;
}

size_t rnr_recomp_state_size(void) {
    return (APU_OFFSET + js_v10_2_apu_snapshot_size() + 7u) & ~(size_t)7u;
}

/* A local corruption check and divergence detector, not authentication. */
static uint32_t state_check(const void *slot, size_t size) {
    const uint8_t *data = (const uint8_t *)slot;
    uint32_t hash = UINT32_C(2166136261);
    for (size_t offset = 4; offset < size; offset += 4) {
        uint32_t part;
        memcpy(&part, data + offset, sizeof(part));
        hash = (hash ^ part) * UINT32_C(16777619);
    }
    return hash;
}

static int state_pack(const RockNRollRacingRecomp *instance, unsigned circuit, uint8_t out[32]) {
    if (instance->mods.assets) memcpy(out, instance->mods.assets->digest, 32);
    else memset(out, 0, 32);
#ifdef RNR_LIBRARY
    /* Preserve the original slot size and digest for every older save.
       Championship slots bind both immutable inputs, including no-pack games. */
    if (circuit == RNR_SERIES_MODE) {
        if (!rnr_series_race(0)) return 0;
        SHA256_CTX hash;
        sha256_init(&hash);
        sha256_update(&hash, out, 32);
        sha256_update(&hash, instance->series_digest, 32);
        sha256_final(&hash, out);
    }
    if (instance->has_fleet) {
        SHA256_CTX hash;
        sha256_init(&hash);
        sha256_update(&hash, out, 32);
        sha256_update(&hash, instance->fleet_digest, 32);
        sha256_final(&hash, out);
    }
    /* Immutable lobby rules. Retain byte-identical legacy slots when all
       drivers follow the original game, reject a mismatched custom grid. */
    if (memcmp(instance->opponents, (uint8_t[4]){0}, 4)) {
        SHA256_CTX hash;
        sha256_init(&hash);
        sha256_update(&hash, out, 32);
        sha256_update(&hash, instance->opponents, 4);
        sha256_final(&hash, out);
    }
#else
    (void)circuit;
#endif
    return 1;
}

int rnr_recomp_state_write(const RockNRollRacingRecomp *instance, void *data, size_t size) {
    RnrRollback *slot = (RnrRollback *)data;
    const uint8_t *machine;
    uint8_t *prefix, *tail;
    if (!instance || instance->failed || !data || ((uintptr_t)data & 7u) ||
        size != rnr_recomp_state_size()) return 0;
    machine = (const uint8_t *)&instance->machine;
    memset(slot, 0, sizeof(*slot));
    slot->version = 1;
    slot->instructions = instance->instruction_count;
    if (!state_pack(instance, instance->mods.circuit, slot->pack)) return 0;
    slot->mods = instance->mods;
    slot->mods.assets = NULL;
#ifdef RNR_LIBRARY
    if (slot->mods.circuit != RNR_SERIES_MODE)
        slot->mods.series_round = slot->mods.series_busy = 0;
#endif
    prefix = (uint8_t *)data + sizeof(*slot);
    memcpy(prefix, machine, PPU_PIXELS);
    memset(prefix + offsetof(JSV10_2Machine, rom), 0, sizeof(instance->machine.rom));
    memset(prefix + offsetof(JSV10_2Machine, scheduler.owner), 0, sizeof(instance->machine.scheduler.owner));
    memset(prefix + offsetof(JSV10_2Machine, timing.plan), 0, sizeof(instance->machine.timing.plan));
    tail = prefix + PPU_PIXELS;
    memcpy(tail, machine + PPU_END, PPU_TAIL);
    memcpy(tail + PPU_TAIL, machine + MACHINE_END, MACHINE_TAIL);
    memset((uint8_t *)data + size - 8, 0, 8);
    if (!rnr_audio_save((uint8_t *)data + APU_OFFSET, size - APU_OFFSET)) return 0;
    slot->check = state_check(data, size);
    return 1;
}

int rnr_recomp_state_read(RockNRollRacingRecomp *instance, const void *data, size_t size) {
    const RnrRollback *slot = (const RnrRollback *)data;
    const uint8_t *prefix, *tail;
    RnrAssets *assets;
    uint8_t pack[32];
    uint8_t *machine;
    uint64_t master;
    if (!instance || !data || ((uintptr_t)data & 7u) ||
        size != rnr_recomp_state_size() || slot->version != 1 || slot->mods.assets ||
        slot->mods.jet_skips == 1 || slot->mods.jet_skips > 6 || slot->mods.jet_active > 15 ||
        (!slot->mods.jet_skips && slot->mods.jet_active) ||
        slot->mods.seats > 4 || slot->mods.menus.count > 4 || slot->mods.menus.turn > 3 ||
        !state_pack(instance, slot->mods.circuit, pack) || memcmp(slot->pack, pack, sizeof pack) ||
        slot->check != state_check(data, size)) return 0;
    prefix = (const uint8_t *)data + sizeof(*slot);
    if (!valid_machine_prefix(prefix, &master) ||
        !rnr_audio_restore((const uint8_t *)data + APU_OFFSET,
                                    js_v10_2_apu_snapshot_size(), master)) return 0;
    assets = instance->mods.assets;
    instance->mods = slot->mods;
    instance->mods.assets = assets;
    instance->instruction_count = slot->instructions;
#ifdef RNR_PHYSICS_CHECK
    rnr_physics_restored();
#endif
    machine = (uint8_t *)&instance->machine;
    begin_video_frame(instance, 0);
    memcpy(machine, prefix, PPU_PIXELS);
    tail = prefix + PPU_PIXELS;
    memcpy(machine + PPU_END, tail, PPU_TAIL);
    memcpy(machine + MACHINE_END, tail + PPU_TAIL, MACHINE_TAIL);
    instance->machine.rom = instance->rom;
    instance->machine.rom_size = RNR_RECOMP_ROM_SIZE;
    instance->machine.scheduler.owner = &instance->machine;
    instance->machine.timing.plan = NULL;
    instance->audio_read_index = instance->audio_write_index = instance->audio_frames = 0;
    instance->audio_overflowed = instance->failed = 0;
    instance->audio_frames_dropped = 0;
    js_v10_2_stop_clear(&instance->stop);
    set_instance_error(instance, "");
    return 1;
}

#ifdef RNR_INDEPENDENT
/* Validate the card against the incoming machine before changing live
   audio or inputs. The caller has checked the full session size. */
int rnr_recomp_valid_opening(const void *data, const RnrOpening *opening) {
    const RnrRollback *slot = (const RnrRollback *)data;
    const uint8_t *machine = (const uint8_t *)(slot+1);
    return rnr_opening_valid(opening,(const JSCPU *)machine,machine + offsetof(JSV10_2Machine,wram));
}

int rnr_recomp_valid_flow(const void *data, unsigned count) {
    const RnrRollback *slot = (const RnrRollback *)data;
#ifdef RNR_NATIVE_ONLY
    /* The first native tick writes the scene tag. Before that only a
       cold checkpoint is meaningful. Check before the audio restore. */
    const uint8_t *prefix = (const uint8_t *)(slot+1);
    uint64_t sequence;
    memcpy(&sequence,prefix+PPU_PIXELS+PPU_TAIL,sizeof sequence);
    if (slot->instructions || (!!sequence != rnr_flow_active(prefix+offsetof(JSV10_2Machine,wram))))
        return 0;
#endif
    return rnr_flow_valid((const uint8_t *)(slot+1) + offsetof(JSV10_2Machine,wram),count);
}

int rnr_recomp_valid_card(const void *data, const RnrDriverMenu *card, unsigned count) {
    const RnrRollback *slot = (const RnrRollback *)data;
    const uint8_t *ram = (const uint8_t *)(slot+1) + offsetof(JSV10_2Machine,wram);
    return rnr_driver_valid(card,ram,&slot->mods.menus,count);
}

int rnr_recomp_valid_review(const void *data, const RnrReview *review, unsigned seats,
                            unsigned tour, unsigned heroes, int champion) {
    const RnrRollback *slot = (const RnrRollback *)data;
    const uint8_t *ram = (const uint8_t *)(slot+1) + offsetof(JSV10_2Machine,wram);
    return rnr_review_valid(review,ram,&slot->mods,seats,tour,heroes,champion);
}

int rnr_recomp_valid_podium(const void *data, const RnrPodium *podium, unsigned seats) {
    const RnrRollback *slot = (const RnrRollback *)data;
    const uint8_t *ram = (const uint8_t *)(slot+1) + offsetof(JSV10_2Machine,wram);
    return rnr_podium_valid(podium,ram,seats);
}

int rnr_recomp_valid_shop(const void *data, const RnrShop *shop, unsigned count) {
    const RnrRollback *slot = (const RnrRollback *)data;
    const uint8_t *ram = (const uint8_t *)(slot+1) + offsetof(JSV10_2Machine,wram);
    return rnr_shop_valid(shop,ram,&slot->mods.menus,count);
}

const RnrAssets *rnr_recomp_art(const RockNRollRacingRecomp *game) {
    return game->mods.assets;
}

int rnr_recomp_restore_grid(RockNRollRacingRecomp *game, const RnrRunning *record) {
    if (!record) rnr_callouts_bind(&game->machine,&game->mods);
    return rnr_race_reload(&game->machine,&game->mods,game->opponents,record);
}

/* Private speculative slots never span the confirmed results handoff.
   The course, menu machine and career stay in place. The audio backend
   appends its own checkpoint immediately after the race state. */
typedef struct {
    uint64_t sequence;
    JSV10_2Apu apu;
    uint16_t extra[2];
    RnrRunning live;
    RnrRaceSpeech speech;
} RaceSlot;
size_t rnr_recomp_fast_size(void) {
    return (sizeof(RaceSlot) + js_v10_2_apu_snapshot_size() + 7u) & ~(size_t)7u;
}
int rnr_recomp_fast_write(RockNRollRacingRecomp *game, void *data) {
    RaceSlot *slot = data;
    if (!rnr_running()) return 0;
    slot->sequence = game->machine.frame_sequence;
    slot->apu = game->machine.apu;
    memcpy(slot->extra,game->mods.pad,sizeof slot->extra);
    memcpy(&slot->live,rnr_running(),sizeof slot->live);
    rnr_speech_read(&slot->speech,game->machine.wram);
    return rnr_audio_save(slot+1,js_v10_2_apu_snapshot_size());
}
int rnr_recomp_fast_read(RockNRollRacingRecomp *game, const void *data) {
    const RaceSlot *slot = data;
    if (!rnr_running() || !rnr_audio_restore(slot+1,js_v10_2_apu_snapshot_size(),
                                                       slot->apu.last_master_clock)) return 0;
    game->machine.frame_sequence = slot->sequence;
    game->machine.scheduler.master_clock = slot->apu.last_master_clock;
    game->machine.apu = slot->apu;
    memcpy(game->mods.pad,slot->extra,sizeof slot->extra);
    game->audio_frames = game->audio_read_index = game->audio_write_index = 0;
    rnr_race_rewind(&slot->live);
    rnr_speech_write(game->machine.wram,&slot->speech);
    return 1;
}
#endif

uint32_t rnr_recomp_state_hash(const RockNRollRacingRecomp *instance) {
    /* One instance per module. No heap work or stack growth on hash ticks. */
    static union {
        RnrRollback header;
        uint8_t bytes[sizeof(RnrRollback) + sizeof(JSV10_2Machine)];
    } scratch;
    const size_t size = rnr_recomp_state_size();
    return size <= sizeof(scratch.bytes) && rnr_recomp_state_write(instance, scratch.bytes, size)
        ? scratch.header.check : 0;
}
#endif

const uint32_t *rnr_recomp_frame_bgra(const RockNRollRacingRecomp *instance) {
    return instance ? instance->frame_pixels : NULL;
}

uint32_t rnr_recomp_frame_width(const RockNRollRacingRecomp *instance) {
    (void)instance;
    return RNR_RECOMP_FRAME_WIDTH;
}

uint32_t rnr_recomp_current_frame(const RockNRollRacingRecomp *instance) {
    return instance ?
        (uint32_t)js_v10_2_frame_sequence(&instance->machine) : 0u;
}

uint64_t rnr_recomp_instruction_count(const RockNRollRacingRecomp *instance) {
    return instance ? instance->instruction_count : 0u;
}

int rnr_recomp_failed(const RockNRollRacingRecomp *instance) {
    return instance ? instance->failed : 1;
}

const char *rnr_recomp_last_error(const RockNRollRacingRecomp *instance) {
    return instance ? instance->last_error : "No static core is loaded.";
}

size_t rnr_recomp_audio_available(const RockNRollRacingRecomp *instance) {
    return instance ? instance->audio_frames : 0u;
}

size_t rnr_recomp_audio_read(RockNRollRacingRecomp *instance,
                                int16_t *interleaved_stereo,
                                size_t frame_capacity) {
    size_t frames;
    size_t first;
    if (!instance || !interleaved_stereo || !frame_capacity) return 0u;
    frames = instance->audio_frames < frame_capacity ?
             instance->audio_frames : frame_capacity;
    first = RNR_FRONTEND_AUDIO_FIFO_FRAMES - instance->audio_read_index;
    if (first > frames) first = frames;
    memcpy(interleaved_stereo,
           instance->audio_samples +
               instance->audio_read_index * RNR_RECOMP_AUDIO_CHANNELS,
           first * RNR_RECOMP_AUDIO_CHANNELS * sizeof(int16_t));
    if (first < frames)
        memcpy(interleaved_stereo + first * RNR_RECOMP_AUDIO_CHANNELS,
               instance->audio_samples,
               (frames - first) * RNR_RECOMP_AUDIO_CHANNELS *
                   sizeof(int16_t));
    instance->audio_read_index =
        (instance->audio_read_index + frames) %
        RNR_FRONTEND_AUDIO_FIFO_FRAMES;
    instance->audio_frames -= frames;
    if (!instance->audio_frames)
        instance->audio_write_index = instance->audio_read_index;
    return frames;
}

size_t rnr_recomp_audio_discard(RockNRollRacingRecomp *instance) {
    size_t frames = instance ? instance->audio_frames : 0u;
    if (instance) {
        instance->audio_frames = 0u;
        instance->audio_read_index = 0u;
        instance->audio_write_index = 0u;
    }
    return frames;
}

int rnr_recomp_audio_overflowed(const RockNRollRacingRecomp *instance) {
    return instance ? instance->audio_overflowed : 0;
}

uint64_t rnr_recomp_audio_dropped_frames(
    const RockNRollRacingRecomp *instance) {
    return instance ? instance->audio_frames_dropped : 0u;
}

void rnr_recomp_audio_clear_overflow(RockNRollRacingRecomp *instance) {
    if (instance) instance->audio_overflowed = 0;
}

int rnr_recomp_widescreen_enabled(const RockNRollRacingRecomp *instance) {
    (void)instance;
    return 0;
}

int rnr_recomp_set_widescreen(RockNRollRacingRecomp *instance, int enabled,
                                 char *error, size_t error_capacity) {
    (void)instance;
    if (!enabled) return 1;
    set_error(error, error_capacity,
              "This Rock n' Roll Racing core does not expose widescreen rendering.");
    return 0;
}

static int unsupported(char *error, size_t error_capacity) {
    set_error(error, error_capacity,
              "This operation is not exposed by the Rock n' Roll Racing static core.");
    return 0;
}

int rnr_recomp_snapshot_save(const RockNRollRacingRecomp *instance,
                                const char *path,
                                char *error, size_t error_capacity) {
    RnrSnapshotHeader header;
    JSV10_2Machine machine;
    uint8_t *apu_snapshot = NULL;
    size_t apu_size;
    FILE *file = NULL;
    int ok = 0;
    if (!instance || instance->failed || !path || !path[0]) {
        set_error(error, error_capacity,
                  "A running Rock n' Roll Racing core and snapshot path are required.");
        return 0;
    }
    apu_size = js_v10_2_apu_snapshot_size();
    if (!apu_size || apu_size > UINT32_MAX) {
        set_error(error, error_capacity, "Static APU snapshot size is invalid.");
        return 0;
    }
    apu_snapshot = (uint8_t *)malloc(apu_size);
    if (!apu_snapshot ||
        !js_v10_2_apu_snapshot_save(&instance->machine.apu,
                                    apu_snapshot, apu_size)) {
        set_error(error, error_capacity, "Unable to capture static APU state.");
        goto done;
    }
    machine = instance->machine;
    machine.rom = NULL;
    machine.scheduler.owner = NULL;
    machine.timing.plan = NULL;
    memset(&header, 0, sizeof(header));
    memcpy(header.magic, "RNRSNAP1", 8u);
    header.version = instance->mods.assets ? RNR_PACK_SNAPSHOT_VERSION : RNR_SNAPSHOT_VERSION;
    header.header_size = snapshot_header_size(instance);
    if (instance->mods.jet_active) {
        header.version = RNR_JET_SNAPSHOT_VERSION;
        ++header.header_size;
    }
    header.machine_size = (uint32_t)sizeof(machine);
    header.apu_size = (uint32_t)apu_size;
    memcpy(header.rom_sha256, k_expected_sha256, sizeof(k_expected_sha256));
    header.instruction_count = instance->instruction_count;
    header.payload_hash = snapshot_hash_bytes(
        UINT64_C(1469598103934665603), &machine, sizeof(machine));
    header.payload_hash = snapshot_hash_bytes(
        header.payload_hash, apu_snapshot, apu_size);
    if (instance->mods.jet_active)
        header.payload_hash = snapshot_hash_bytes(header.payload_hash, &instance->mods.jet_active, 1);
    file = fopen(path, "wb");
    if (!file) {
        set_error(error, error_capacity, "Unable to create the snapshot file.");
        goto done;
    }
    if (fwrite(&header, 1u, sizeof(header), file) != sizeof(header) ||
        (instance->mods.assets && fwrite(instance->mods.assets->digest, 1u, 32u, file) != 32u) ||
        (instance->mods.jet_active && fwrite(&instance->mods.jet_active, 1, 1, file) != 1) ||
        fwrite(&machine, 1u, sizeof(machine), file) != sizeof(machine) ||
        fwrite(apu_snapshot, 1u, apu_size, file) != apu_size) {
        set_error(error, error_capacity, "Unable to write the complete snapshot file.");
        goto done;
    }
    if (fclose(file) != 0) {
        file = NULL;
        set_error(error, error_capacity, "Unable to finish the snapshot file.");
        goto done;
    }
    file = NULL;
    set_error(error, error_capacity, "");
    ok = 1;
done:
    if (file) fclose(file);
    free(apu_snapshot);
    return ok;
}

static int load_snapshot(RockNRollRacingRecomp *instance, const char *path,
                         char *error, size_t error_capacity, int title_only) {
    const int packed = !title_only && instance && instance->mods.assets;
    uint8_t jet_active = 0;
    RnrSnapshotHeader header;
    JSV10_2Machine *loaded_machine = NULL;
    JSV10_2Machine *old_machine = NULL;
    uint8_t *loaded_apu = NULL;
    uint8_t *old_apu = NULL;
    size_t apu_size;
    uint64_t payload_hash;
    FILE *file = NULL;
    int trailing;
    int ok = 0;
    if (!instance || !path || !path[0]) {
        set_error(error, error_capacity,
                  "A loaded Rock n' Roll Racing core and snapshot path are required.");
        return 0;
    }
    apu_size = js_v10_2_apu_snapshot_size();
    loaded_machine = (JSV10_2Machine *)malloc(sizeof(*loaded_machine));
    old_machine = (JSV10_2Machine *)malloc(sizeof(*old_machine));
    loaded_apu = (uint8_t *)malloc(apu_size);
    old_apu = (uint8_t *)malloc(apu_size);
    if (!loaded_machine || !old_machine || !loaded_apu || !old_apu) {
        set_error(error, error_capacity, "Out of memory loading the snapshot.");
        goto done;
    }
    file = fopen(path, "rb");
    if (!file || fread(&header, 1u, sizeof(header), file) != sizeof(header) ||
        memcmp(header.magic, "RNRSNAP1", 8u) != 0 ||
        (header.version != (packed ? RNR_PACK_SNAPSHOT_VERSION : RNR_SNAPSHOT_VERSION) &&
         (title_only || header.version != RNR_JET_SNAPSHOT_VERSION)) ||
        header.header_size != (title_only ? sizeof(header) : snapshot_header_size(instance)) +
                              (header.version == RNR_JET_SNAPSHOT_VERSION ? 1u : 0u) ||
        header.machine_size != sizeof(*loaded_machine) ||
        header.apu_size != apu_size ||
        memcmp(header.rom_sha256, k_expected_sha256,
               sizeof(k_expected_sha256)) != 0) {
        set_error(error, error_capacity,
                  "The snapshot is invalid or belongs to another build or asset pack.");
        goto done;
    }
    if (packed) {
        uint8_t digest[32];
        if (fread(digest, 1u, sizeof(digest), file) != sizeof(digest) ||
            memcmp(digest, instance->mods.assets->digest, sizeof(digest))) {
            set_error(error, error_capacity, "This snapshot requires a different asset pack.");
            goto done;
        }
    }
    if (header.version == RNR_JET_SNAPSHOT_VERSION &&
        (fread(&jet_active, 1, 1, file) != 1 || !jet_active || jet_active > 15)) {
        set_error(error, error_capacity, "Invalid jump state in snapshot.");
        goto done;
    }
    if (fread(loaded_machine, 1u, sizeof(*loaded_machine), file) !=
            sizeof(*loaded_machine) ||
        fread(loaded_apu, 1u, apu_size, file) != apu_size ||
        (trailing = fgetc(file)) != EOF) {
        set_error(error, error_capacity, "The snapshot file is incomplete or has trailing data.");
        goto done;
    }
    fclose(file);
    file = NULL;
    payload_hash = snapshot_hash_bytes(
        UINT64_C(1469598103934665603), loaded_machine,
        sizeof(*loaded_machine));
    payload_hash = snapshot_hash_bytes(payload_hash, loaded_apu, apu_size);
    if (jet_active) payload_hash = snapshot_hash_bytes(payload_hash, &jet_active, 1);
    if (payload_hash != header.payload_hash ||
        loaded_machine->rom != NULL ||
        loaded_machine->rom_size != RNR_RECOMP_ROM_SIZE ||
        loaded_machine->scheduler.owner != NULL ||
        loaded_machine->timing.plan != NULL ||
        !loaded_machine->apu.acquired) {
        set_error(error, error_capacity, "The snapshot payload failed validation.");
        goto done;
    }
    /* The shared entry point is a stock, input-free title, never a save.
       Validate it before changing the running machine or its sound state. */
    if (title_only && (loaded_machine->frame_sequence != 1045u ||
                       loaded_machine->wram[0x355] != 12 || loaded_machine->wram[0x330])) {
        set_error(error, error_capacity, "Expected the first interactive title frame.");
        goto done;
    }
#ifdef RNR_NATIVE_ONLY
    /* A raw machine snapshot lacks the session and race records. Only
       the neutral native title can be restored without those records. */
    if (header.instruction_count || loaded_machine->frame_sequence != 1045u ||
        !rnr_flow_intro(loaded_machine->wram) || loaded_machine->wram[0x355] != 12 ||
        loaded_machine->wram[0x330] || !rnr_flow_valid(loaded_machine->wram,RNR_ROSTER)) {
        set_error(error, error_capacity, "Expected a native title snapshot.");
        goto done;
    }
#endif
    *old_machine = instance->machine;
    if (!js_v10_2_apu_snapshot_save(&instance->machine.apu,
                                    old_apu, apu_size)) {
        set_error(error, error_capacity,
                  "Unable to preserve the current APU state before loading.");
        goto done;
    }
    instance->machine = *loaded_machine;
    instance->machine.rom = instance->rom;
    instance->machine.scheduler.owner = &instance->machine;
    if (!js_v10_2_apu_snapshot_load(&instance->machine.apu,
                                    loaded_apu, apu_size,
                                    error, error_capacity)) {
        instance->machine = *old_machine;
        instance->machine.rom = instance->rom;
        instance->machine.scheduler.owner = &instance->machine;
        (void)js_v10_2_apu_snapshot_load(&instance->machine.apu,
                                         old_apu, apu_size, NULL, 0u);
        goto done;
    }
    js_v10_2_apu_set_sink(audio_sink, instance);
    instance->instruction_count = header.instruction_count;
#ifdef RNR_PHYSICS_CHECK
    rnr_physics_restored();
#endif
    memset(instance->mods.pickup, 0, sizeof(instance->mods.pickup));
    instance->mods.jet_active = instance->mods.jet_skips ? jet_active : 0;
#ifdef RNR_LIBRARY
    instance->mods.series_round = instance->mods.series_busy = 0;
#endif
    instance->audio_read_index = 0u;
    instance->audio_write_index = 0u;
    instance->audio_frames = 0u;
    instance->audio_overflowed = 0;
    instance->audio_frames_dropped = 0u;
    instance->failed = 0;
    js_v10_2_stop_clear(&instance->stop);
    set_instance_error(instance, "");
#ifdef __EMSCRIPTEN__
    begin_video_frame(instance, 0);
#endif
#ifndef RNR_NATIVE_ONLY
    convert_frame(instance);
#endif
    set_error(error, error_capacity, "");
    ok = 1;
done:
    if (file) fclose(file);
    free(old_apu);
    free(loaded_apu);
    free(old_machine);
    free(loaded_machine);
    return ok;
}

int rnr_recomp_snapshot_load(RockNRollRacingRecomp *instance, const char *path,
                             char *error, size_t error_capacity) {
    return load_snapshot(instance, path, error, error_capacity, 0);
}

#ifdef RNR_LIBRARY
int rnr_recomp_title_load(RockNRollRacingRecomp *instance, const char *path,
                          char *error, size_t error_capacity) {
    if (!instance || instance->instruction_count ||
        (instance->mods.assets && instance->mods.assets->replaces_media)) {
        set_error(error, error_capacity, "Shared title unavailable for this session.");
        return 0;
    }
    return load_snapshot(instance, path, error, error_capacity, 1);
}
#endif

int rnr_recomp_sram_copy(const RockNRollRacingRecomp *instance,
                            void *destination, size_t capacity) {
    (void)instance; (void)destination; (void)capacity;
    return 0;
}

int rnr_recomp_sram_load(RockNRollRacingRecomp *instance,
                            const void *source, size_t size,
                            char *error, size_t error_capacity) {
    (void)instance; (void)source; (void)size;
    return unsupported(error, error_capacity);
}

int rnr_recomp_sram_dirty(const RockNRollRacingRecomp *instance) {
    (void)instance;
    return 0;
}

void rnr_recomp_sram_mark_clean(RockNRollRacingRecomp *instance) {
    (void)instance;
}

static int write_diagnostic(const RockNRollRacingRecomp *instance,
                            const char *path, const char *mode,
                            const char *section_title,
                            const char *screenshot_path,
                            char *error, size_t error_capacity) {
    FILE *file;
    if (!instance || !path || !path[0]) {
        set_error(error, error_capacity,
                  "A loaded static core and diagnostic path are required.");
        return 0;
    }
    file = fopen(path, mode);
    if (!file) {
        set_error(error, error_capacity, "Unable to write the diagnostic log.");
        return 0;
    }
    if (section_title && section_title[0])
        (void)fprintf(file, "\r\n--- %s ---\r\n", section_title);
    (void)fprintf(file,
        "Rock n' Roll Racing static-core diagnostic\r\n"
        "frame=%llu frame_sequence=%llu master_clock=%llu "
        "scanline=%u hclock=%u\r\n"
        "cpu=%02X:%04X A=%04X X=%04X Y=%04X S=%04X D=%04X "
        "P=%02X E=%u\r\n"
        "instructions=%llu smp_pc=%04X smp_cycles=%llu pcm_frames=%llu\r\n"
        "failed=%d stop_reason=%u stop_address=%06X last_error=%s\r\n"
        "screenshot=%s\r\n",
        (unsigned long long)instance->machine.frame_sequence,
        (unsigned long long)instance->machine.frame_sequence,
        (unsigned long long)instance->machine.scheduler.master_clock,
        (unsigned)instance->machine.scheduler.scanline,
        (unsigned)instance->machine.scheduler.hclock,
        (unsigned)instance->machine.cpu.pbr,
        (unsigned)instance->machine.cpu.pc,
        (unsigned)instance->machine.cpu.a,
        (unsigned)instance->machine.cpu.x,
        (unsigned)instance->machine.cpu.y,
        (unsigned)instance->machine.cpu.s,
        (unsigned)instance->machine.cpu.d,
        (unsigned)instance->machine.cpu.p,
        (unsigned)instance->machine.cpu.e,
        (unsigned long long)instance->instruction_count,
        (unsigned)instance->machine.apu.entry_pc,
        (unsigned long long)instance->machine.apu.smp_cycles,
        (unsigned long long)instance->machine.apu.pcm_frames,
        instance->failed, (unsigned)instance->stop.reason,
        (unsigned)instance->stop.address,
        instance->last_error[0] ? instance->last_error : "none",
        screenshot_path && screenshot_path[0] ? screenshot_path : "none");
    if (fclose(file) != 0) {
        set_error(error, error_capacity, "Unable to finish the diagnostic log.");
        return 0;
    }
    return 1;
}

int rnr_recomp_write_diagnostic_log(
    const RockNRollRacingRecomp *instance, const char *path,
    const char *screenshot_path, char *error, size_t error_capacity) {
    return write_diagnostic(instance, path, "wb", NULL, screenshot_path,
                            error, error_capacity);
}

int rnr_recomp_append_diagnostic_log(
    const RockNRollRacingRecomp *instance, const char *path,
    const char *section_title, char *error, size_t error_capacity) {
    return write_diagnostic(instance, path, "ab", section_title, NULL,
                            error, error_capacity);
}
