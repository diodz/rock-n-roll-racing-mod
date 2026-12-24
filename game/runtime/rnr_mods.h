#ifndef RNR_MODS_H
#define RNR_MODS_H

#include "v10_2_machine.h"
#include "rnr_course.h"
#include "rnr_assets.h"
#include "rnr_voice.h"
#ifdef RNR_LIBRARY
#include "rnr_track.h"
#include "rnr_series.h"
#endif

typedef struct RnrDriverProfile {
    uint8_t enabled;
    uint8_t hero;
    uint8_t model;
    uint32_t upgrades;
} RnrDriverProfile;

/* Only the browser enables the extended New Game sequence. These byte
   fields travel with a browser save, including a suspended menu turn. */
typedef struct RnrMenus {
    uint8_t count, turn, phase, revision;
    uint8_t bank[3][26]; /* P2 backup, P3, P4 */
} RnrMenus;

/* Settings belong to the host session, outside the serialized SNES state.
   Zero-initialization selects the original rules. */
typedef struct RnrMods {
    uint8_t circuit;
    uint8_t speed_percent;
    uint8_t seats;
    uint8_t driving;
    uint16_t pad[2];
    uint16_t pressed[2];
    RnrDriverProfile profile[2];
    RnrMenus menus;
#ifdef RNR_LIBRARY
    /* Two previously unused alignment bytes in browser rollback slots. */
    uint8_t series_round, series_busy;
#endif
    /* Monotonic events for two-player career setup, grid entry and review. */
    uint32_t career_requests;
    uint32_t race_requests;
    uint32_t division_resets;
    uint32_t trophy_requests;
    uint8_t points[2];
    /* Two former alignment bytes, included in quicksaves and rollback.
       Zero means original rules. Each bit represents one paid jump. */
    uint8_t jet_skips, jet_active;
    /* Cumulative in-race rewards in dollars, indexed by car_index - 2. */
    uint32_t bonus[2];
    /* Camera feedback lives in browser checkpoints, outside SNES memory. */
    struct { uint16_t tile; uint8_t ticks; } pickup[4];
    RnrAssets *assets;
} RnrMods;

int rnr_mods_set(RnrMods *mods, int circuit, int speed_percent);
int rnr_mods_set_race(RnrMods *mods, int circuit, int speed_percent, int jet_skips);
/* 2 returns both opponents to the CPU. 3 or 4 gives the extra drivers
   control at the next race update. Use the same SNES masks as P1 and P2. */
int rnr_mods_set_drivers(RnrMods *mods, int seats, uint16_t p3, uint16_t p4);
/* Car indices 2/3, roster IDs including loaded custom drivers, models 0..4 (-1 clears the profile).
   Engine, tires, armor, shocks: levels 0..3 at bits 0, 2, 4, 6.
   Equipment Y, A, X: levels 0..6 at bits 8, 11, 14 (one to seven charges).
   Changes apply when the next career race initializes the car. */
int rnr_mods_set_profile(RnrMods *mods, int car_index, int hero, int model,
                         unsigned upgrades);
/* Install an occupied extra seat on the grid, advancing the paint and
   vehicle counters shared with CPU cars. Returns zero for unassigned slots. */
int rnr_mods_grid_profile(const RnrMods *mods, JSV10_2Machine *m, unsigned car);
/* Current division scores in native units (1 = 100 displayed points).
   The host updates these after settlement and on snapshot restore. */
int rnr_mods_set_points(RnrMods *mods, int p3, int p4);
void rnr_menu_rotate(RnrMenus *u, JSV10_2Machine *m, unsigned phase);
/* Clear held buttons and pending taps on pause, focus loss, reset or load. */
void rnr_mods_release_drivers(RnrMods *mods);
int rnr_mods_race_active(const RnrMods *mods, const JSV10_2Machine *machine);
void rnr_mods_apply(RnrMods *mods, JSV10_2Machine *machine);
#ifdef RNR_LIBRARY
void rnr_series_step(RnrMods *mods, JSV10_2Machine *m);
#endif

/* Keep the default path free of function calls per instruction. */
static inline void rnr_mods_before_step(RnrMods *mods, JSV10_2Machine *m) {
#ifdef RNR_ROM_AUDIT
    if (m->cpu.pbr == 0x80u && (m->cpu.pc == 0xc254u || m->cpu.pc == 0xdcbfu))
        rnr_track_checkpoint(m);
#endif
    if (m->cpu.pbr != 0x80u) {
        if (m->cpu.pbr == 0x92u) {
            rnr_course_before_step(m);
#ifdef RNR_LIBRARY
            if (m->cpu.pc == 0xe5f2u) rnr_mods_apply(mods, m);
            if (mods->circuit == RNR_SERIES_MODE &&
                (m->cpu.pc == 0xe5f5u || m->cpu.pc == 0xf4e9u)) rnr_series_step(mods, m);
#endif
            if (m->cpu.pc == 0xe61fu && mods->assets) rnr_mods_apply(mods, m);
            return;
        }
        if (m->cpu.pbr == 0x9fu) {
            switch (m->cpu.pc) {
            case 0xf593: case 0xf619: case 0xfd35: case 0xfd38:
            case 0xf756: case 0xf760: case 0xf764: case 0xf77e:
                rnr_mods_apply(mods, m);
                break;
            }
            return;
        }
        if (m->cpu.pbr != 0x81u) return;
        if (mods->menus.count) {
            switch (m->cpu.pc) {
            case 0xacc2: case 0xace1: case 0xad03: case 0xace4:
            case 0xa5a0: case 0x8d91: case 0xb190: case 0xdea2:
            case 0xa61f: case 0x8cdf: case 0xaf6e:
            case 0xa5ec: case 0xa902: case 0xa94d: case 0x8eae:
                rnr_mods_apply(mods, m);
                return;
            }
        }
        switch (m->cpu.pc) {
#ifdef RNR_LIBRARY
        case 0x8e32:
#endif
        /* Completed tile and palette transfers, before DMA to the screen. */
        case 0xa85e: case 0xa86a: case 0xb365: case 0xb37b: case 0xb40e: case 0xb420:
        case 0xfb7e: case 0xfba5: case 0xfbe8: case 0xfc0f: case 0xfc33: case 0xfc5a:
        case 0xfc73: case 0xfc98: case 0xfcb1: case 0xfcd6:
        case 0xa801: case 0xa847: case 0xdeaf: case 0xa85a: case 0xa866:
        case 0xa8f6: case 0xa909: case 0xa943: case 0xaa7b: case 0xabc2:
        case 0xaca5: case 0xacbc: case 0xb337: case 0xb361: case 0xb377:
        case 0xb3c0: case 0xb3cb: case 0xb409: case 0xbfea:
        case 0xfb6c: case 0xfb7a: case 0xfba1: case 0xfbd6: case 0xfbe4: case 0xfc0b:
        case 0xfc27: case 0xfc2f: case 0xfc56: case 0xfc69: case 0xfc6f: case 0xfc94:
        case 0xfca7: case 0xfcad: case 0xfcd2:
        case 0xac96: case 0xc913: case 0xc96b:
#if defined(_WIN32) && !defined(RNR_LIBRARY)
        case 0xc985:
#endif
        case 0xabeb: case 0xf9c1: case 0xfabf: case 0xfaf3:
        case 0xc690: case 0xc6f5: case 0xc8c8: case 0xc8d2:
        case 0xc94d: case 0xc95d: case 0xc99f: case 0xc9a7:
        case 0xcf6d: case 0xd883: case 0xd899: case 0xde00:
            rnr_mods_apply(mods, m);
            break;
        case 0x80ca:
            if (mods->driving) rnr_mods_apply(mods, m);
            break;
        }
        return;
    }
#ifdef RNR_LIBRARY
    if (m->cpu.pc == 0xc258u || m->cpu.pc == 0xdcbfu ||
        m->cpu.pc == 0xdce5u || m->cpu.pc == 0xb99cu)
        rnr_track_before_step(m);
    if ((m->cpu.pc == 0x80c4u && mods->series_busy) || m->cpu.pc == 0x8ad4u || m->cpu.pc == 0xe086u) {
        rnr_mods_apply(mods, m);
        return;
    }
    if (mods->circuit == RNR_SERIES_MODE && mods->series_busy) {
        switch (m->cpu.pc) {
        case 0x80b3: case 0x80b7: case 0xc1fb: case 0xc204: case 0xc25b:
        case 0x8923: case 0x8cb9:
            rnr_series_step(mods, m);
            return;
        }
    }
#endif
#if defined(_WIN32) && !defined(RNR_LIBRARY)
    if (m->cpu.pc == 0x80c4u) {
        rnr_mods_apply(mods, m);
        return;
    }
#endif
    if (mods->assets && (m->cpu.pc == 0xfbceu || m->cpu.pc == 0xfc5bu)) {
        rnr_custom_voice(mods->assets, m);
    } else if (mods->assets && (m->cpu.pc == 0x85b5u || m->cpu.pc == 0x8458u)) {
        rnr_assets_after_decode(mods->assets, m);
    } else if (m->cpu.pc == 0x80a2u || m->cpu.pc == 0x8a51u || m->cpu.pc == 0xe285u ||
        (mods->circuit && mods->circuit <= 4 && m->cpu.pc == 0x80b3u) ||
        ((mods->assets || mods->circuit > RNR_STOCK_LAST) && m->cpu.pc == 0x80b7u) ||
        (mods->assets && m->cpu.pc == 0xe086u) ||
        (mods->speed_percent && m->cpu.pc == 0xa01du) ||
        (mods->jet_skips && (m->cpu.pc == 0x9917u ||
            (mods->jet_active && (m->cpu.pc == 0xb767u || m->cpu.pc == 0x92bdu))))) {
        rnr_mods_apply(mods, m);
    } else if (mods->seats || mods->driving) {
        switch (m->cpu.pc) {
        case 0x8a82: case 0xaf4c: case 0xaf63: case 0xaf73: case 0xafc9: case 0xb029:
        case 0x9083: case 0xb3bb: case 0xb501: case 0x9aa7: case 0xbc98:
        case 0xdfc7: case 0xb695: case 0xf973: case 0xf9ba: case 0xfb88:
            rnr_mods_apply(mods, m);
            break;
        }
    }
}

#endif
