#include "rnr_race_host.h"
#include "rnr_race_view.h"
#include "rnr_events10.h"
#include "rnr_standings.h"
#include "rnr_podium.h"
#include "rnr_sound.h"
#include "rnr_flow.h"
#include <emscripten/emscripten.h>
#include <string.h>

/* One independent game per worker. A mode change only affects future
   grids, so older input journals can finish their last race unchanged. */
static int enabled, projected, slots;
static RnrGrid course;
static RnrRunning run;
static JSV10_2Machine view;
static int exhibition;
#ifdef RNR_NATIVE_ONLY
unsigned rnr_music_winner, rnr_music_grid;
#endif
static int legacy_calls;

#ifdef RNR_FAMILY
/* Historical rules only apply to the recorded portion of a journal. */
static int legacy_grapple;
EMSCRIPTEN_KEEPALIVE void rnr_legacy_callouts(int value) { legacy_calls = !!value; }
EMSCRIPTEN_KEEPALIVE void rnr_legacy_grapple(int value) { legacy_grapple = !!value; }
#endif
int rnr_historical_calls(const uint8_t *ram) {
#ifdef RNR_FAMILY
    /* Only earlier Family journals depend on the compatibility loader. */
    return legacy_calls || (rnr_flow_enabled() && !rnr_flow_active(ram));
#else
    (void)ram;
    return 0;
#endif
}

EMSCRIPTEN_KEEPALIVE int rnr_independent(int value) {
    if (value) slots = 1; /* Preserve allocation sizes across migration. */
    return enabled = !!value;
}
int rnr_race_slots(void) { return slots; }
void rnr_race_mix(int16_t *left, int16_t *right) {
    if (run.race.humans) rnr_callouts_mix(&run.voice,left,right);
}
int rnr_independent_enabled(void) { return enabled; }
EMSCRIPTEN_KEEPALIVE int rnr_race_active(void) { return run.race.humans != 0; }
const RnrRunning *rnr_running(void) { return rnr_race_active() ? &run : NULL; }
const RnrGrid *rnr_running_grid(void) { return &course; }
const RnrRace *rnr_running_race(void) { return rnr_race_active() ? &run.race : NULL; }
void rnr_race_reset(void) { memset(&run,0,sizeof run); projected = 0; }

void rnr_race_options(const RnrMods *mods, const uint8_t profiles[4]) {
    if (!rnr_running()) return;
    if (!exhibition) {
        course.speed_percent = mods->speed_percent ? mods->speed_percent : 100;
        course.jet_skips = mods->jet_skips;
    }
    for (unsigned i = 0; i < 4; ++i) course.cars[i].profile = profiles[i];
}

void rnr_race_seats(unsigned n) {
    if (!rnr_running() || exhibition || run.race.humans < 2 || run.race.phase >= RACE_FINISH) return;
    if (run.race.paused > n) run.race.paused = run.race.pause_choice = 0;
    run.race.humans = (uint8_t)n;
}

int rnr_race_open(const JSV10_2Machine *m, const RnrMods *mods, const uint8_t profiles[4], unsigned seats) {
    if (!rnr_grid_import(&course,m,mods,profiles)) return 0;
    rnr_race_reset();
    exhibition = m->wram[0x31c] || rnr_flow_demo(m->wram);
    rnr_callouts_init(&run.voice,m,mods);
    course.refined = rnr_results_enabled();
#ifdef RNR_NATIVE_ONLY
    rnr_music_winner = 0;
    rnr_music_grid = m->frame_sequence;
#endif
    run.routing = (seats == 1 && m->wram[0x33b]) | (course.refined << 1);
    run.sound_phase = m->wram[0x1a60];
    return rnr_race_begin(&run.race,&course,seats);
}

void rnr_race_rewind(const RnrRunning *saved) {
    memcpy(&run,saved,sizeof run);
    course.refined = run.routing >> 1;
    projected = 0;
}

int rnr_race_reload(const JSV10_2Machine *m, const RnrMods *mods, const uint8_t profiles[4], const RnrRunning *saved) {
    if (!saved) { rnr_race_reset(); return 1; }
    const RnrRace *r = &saved->race;
    if (!r->humans || r->humans > 4 || r->paused > r->humans || r->phase > RACE_PODIUM ||
        saved->routing > 3 || ((saved->routing & 1) && r->humans != 1) ||
        !rnr_grid_import(&course,m,mods,profiles)) return 0;
    for (unsigned i = 0; i < 4; ++i) {
        const RnrRaceCar *c = &r->cars[i];
        if (c->laps > course.laps || c->cursor > 15 || c->reverse > 15 ||
            c->vehicle.heading >= 32 || c->safe_cell >= 64 || c->road.cell >= 64 ||
            c->burn > RNR_BURN_TICKS || c->heat_delay > 4 ||
            c->vehicle.slide < -8 || c->vehicle.slide > 8 || c->vehicle.burst > 9 ||
            c->road.tile > 23 || c->safe_heading >= 32) return 0;
    }
    exhibition = m->wram[0x31c] || rnr_flow_demo(m->wram);
#ifdef RNR_NATIVE_ONLY
    rnr_music_grid = m->frame_sequence - r->tick;
    rnr_music_winner = 0;
#endif
    rnr_callouts_bind(m,mods);
    rnr_race_rewind(saved);
    return 1;
}

const JSV10_2Machine *rnr_projection(const JSV10_2Machine *m) {
    if (!projected) {
        view.rom = m->rom;
        view.rom_size = m->rom_size;
        memcpy(view.wram,m->wram,sizeof view.wram);
        memcpy(view.ppu.vram,m->ppu.vram,sizeof view.ppu.vram);
        memcpy(view.ppu.cgram,m->ppu.cgram,sizeof view.ppu.cgram);
        rnr_race_view(&view,&course,&run.race);
        projected = 1;
    }
    return &view;
}

int rnr_race_advance(JSV10_2Machine *m, const uint16_t pads[4]) {
    RnrRaceEvents ev;
    uint16_t input[4] = {0};
    for (unsigned i = 0; i < run.race.humans; ++i) input[i] = pads[i+(run.routing & 1)];
#ifdef RNR_FAMILY
    course.legacy_grapple = (uint8_t)legacy_grapple;
#endif
    rnr_race_tick(&run.race,&course,input,&ev);
    if (rnr_historical_calls(m->wram))
        rnr_callouts_replay(&run.voice,&run.race,&ev,course.refined,legacy_calls);
    else rnr_callouts_tick(&run.voice,&run.race,&course,&ev,m->wram);
    projected = 0;
    /* Clock presentation audio from display frames alone. No audio
       result or port affects the race model. */
    unsigned effect = ev.wreck || ev.detonate ? 9 : ev.hit ? 5 : ev.pickup ? 28 : ev.oil ? 16 :
                      ev.latch || ev.snap ? 12 : ev.hook || ev.rear || (ev.forward & ~ev.minigun) ? 11 :
                      ev.jump || ev.boost ? 4 : ev.crash ? 12 : ev.lap ? 28 : ev.skid ? 10 : 0;
    return rnr_sound_tick(m,&run.sound_phase,effect,2);
}

static void credit(uint8_t *wallet, unsigned dollars) {
    for (unsigned i = 0; i < 4; ++i) {
        dollars += (wallet[i] >> 4)*10u + (wallet[i] & 15u);
        wallet[i] = (uint8_t)(((dollars/10u % 10u) << 4) | (dollars % 10u));
        dollars /= 100u;
    }
}

/* Translate the completed result exactly once, before returning control to
   the career screens. The confirmed podium applies placement prizes. */
int rnr_race_close(JSV10_2Machine *m, RnrMods *mods) {
    const RnrRace *r = &run.race;
    uint8_t places[4], order[4], *ram = m->wram;
    for (unsigned i = 0; i < 4; ++i) places[i] = r->cars[i].place;
    if (r->phase != RACE_PODIUM || !rnr_invert_standings(places,order)) return 0;
#ifdef RNR_NATIVE_ONLY
    rnr_music_winner = 0;
    for (unsigned rank = 0; rank < 4; ++rank) {
        unsigned car = order[rank];
        if (car < r->humans && !(r->retired & (1u << car))) {
            rnr_music_winner = 1 + car + (run.routing & 1);
            break;
        }
    }
#endif
    ram[0x1a60] = run.sound_phase;
    ram[0xbfe] = ram[0xbee] = ram[0xbeb] = 1;
    ram[0xbef] = 0;
    ram[0xbed] = 1u << order[0];
    ram[0xb8e] = r->finished;
    ram[0x328] = 3;
    for (unsigned i = 0; i < 4; ++i) {
        ram[0xef1+i] = r->cars[i].laps;
        ram[0xc41+i] = r->cars[i].credit;
    }
    memcpy(ram+0xefd,places,4);
    for (unsigned i = 0; i < r->humans; ++i) {
        if (i < 2) {
            ram[0xe1c+i] = (r->retired >> i) & 1;
            credit(ram+0xe06+4*i,r->cars[i].bonus);
        } else mods->bonus[i-2] += r->cars[i].bonus;
    }
    rnr_mods_release_drivers(mods);
    rnr_race_reset();
    return 1;
}
