/* Family supplies the results to the timed stores that update each car.
   The separate check builds either observe or compare native control.
   No comparison result decides which physics to use. */
#include <emscripten/emscripten.h>
#include <string.h>
#include "rnr_physics_check.h"
#include "rnr_bot_check.h"
#include "rnr_rival_check.h"
#include "rnr_contact.h"
#include "rnr_library.h"
#include "rnr_vehicle.h"

enum { NONE, DRIVE, POSITION };
enum { SPEED = 1, VX, VY, HEADING, TURN, POWER, GRIP, SLOPE, SLIP, LIMIT, X, Y,
       RECOVERY, RECOVERY_TIMER, CAR };
#ifdef RNR_PHYSICS_CHECK
typedef struct {
    uint32_t drive[4], position[4], mismatches, unpaired;
    uint32_t frame, car, field, expected, actual, pc;
    uint32_t throttle, brake, coast, boost, air, sharp, bot, recovery;
    uint32_t drives_written, positions_written, shifts, steering_written, limits_written;
} Statistics;
_Static_assert(sizeof(Statistics) == 29 * sizeof(uint32_t), "Update physics-parity.mjs");

/* As with the browser session there is one machine per Wasm module. */
static Statistics stats;
#ifndef RNR_PHYSICS_NATIVE
static struct {
    RnrVehicle car;
    unsigned pending, id, recovering, arrived, limit;
} prediction;
#endif

EMSCRIPTEN_KEEPALIVE const Statistics *rnr_physics_stats(void) { return &stats; }

static uint32_t object_batch[6];
EMSCRIPTEN_KEEPALIVE const uint32_t *rnr_physics_object_batch(void) { return object_batch; }

#ifdef RNR_PHYSICS_NATIVE
EMSCRIPTEN_KEEPALIVE int rnr_physics_native(void) { return 1; }
void rnr_physics_count_shift(unsigned instructions) { stats.shifts += instructions; }

/* One-shot negative control for the local harness. Alter the native input
   only, never the machine or its saved state. */
static unsigned test_input;
EMSCRIPTEN_KEEPALIVE int rnr_physics_test_input(unsigned operation) {
    if (test_input || operation < DRIVE || operation > TEST_OBJECT_FRAME) return 0;
    test_input = operation;
    return 1;
}
int rnr_physics_test_consume(unsigned operation) {
    if (test_input != operation) return 0;
    test_input = 0;
    return 1;
}
#endif

void rnr_physics_restored(void) {
    /* Never carry a test input or prediction from a discarded future. */
    rnr_contact_restored();
    rnr_bot_restored();
#ifdef RNR_PHYSICS_NATIVE
    test_input = 0;
#else
    if (prediction.pending) ++stats.unpaired;
    memset(&prediction, 0, sizeof prediction);
#endif
}

void rnr_physics_reset(void) {
    rnr_physics_restored();
    rnr_contact_reset();
    rnr_elevation_reset();
    rnr_bot_reset();
    rnr_rival_reset();
    rnr_navigation_reset();
    rnr_lap_reset();
    rnr_standings_reset();
    rnr_finish_reset();
    rnr_pickup_reset();
    rnr_damage_reset();
    rnr_respawn_reset();
    rnr_object_motion_reset();
    rnr_object_hit_reset();
    rnr_object_life_reset();
    rnr_opponent_reset();
    rnr_object_spawn_reset();
    memset(object_batch, 0, sizeof object_batch);
    memset(&stats, 0, sizeof stats);
}
#endif

static int16_t word(const uint8_t *p) {
    return (int16_t)(p[0] | (unsigned)p[1] << 8);
}

static int32_t coordinate(const uint8_t *p) {
    return word(p+1) * 256 + p[0];
}

#ifdef RNR_PHYSICS_CHECK
void rnr_physics_compare(const JSV10_2Machine *m, unsigned car, unsigned field,
                         int expected, int actual) {
    if (expected == actual) return;
    if (++stats.mismatches != 1) return;
    stats.frame = (uint32_t)m->frame_sequence;
    stats.car = car;
    stats.field = field;
    stats.expected = (uint32_t)expected;
    stats.actual = (uint32_t)actual;
    stats.pc = m->cpu.pc;
}

static void compare(const JSV10_2Machine *m, unsigned field, int expected, int actual) {
#ifdef RNR_PHYSICS_NATIVE
    unsigned car = m->cpu.x;
#else
    unsigned car = prediction.id;
#endif
    rnr_physics_compare(m, car, field, expected, actual);
}
#define COUNT(field) (++stats.field)
#else
#define compare(...) ((void)0)
#define COUNT(field) ((void)0)
#endif

static RnrVehicle read_car(const uint8_t *r, unsigned id) {
    return (RnrVehicle){
        .x = coordinate(r + 0xdc + 3*id), .y = coordinate(r + 0xee + 3*id),
        .vx = (int8_t)r[0x80+id], .vy = (int8_t)r[0x84+id], .speed = (int8_t)r[0x48+id],
        .heading = r[0xc7a+id], .turn_phase = r[0xc9f+id], .power_phase = r[0xc97+id],
        .grip_phase = r[0xc9b+id], .slope_phase = r[0xc72+id], .slip = r[0xcbd+id]
    };
}

static RnrDriveInput controls(const JSV10_2Machine *m, const RnrMods *mods, unsigned i) {
    const uint8_t *r = m->wram;
    int extra = i >= 2 && i < mods->driving && rnr_mods_race_active(mods, m);
    return (RnrDriveInput){
        .automatic = r[0xe25+i] && !extra, .target_heading = r[0xa4f+i],
        .left = r[0xa62+i], .right = r[0xa66+i], .sharp = r[0xa72+i],
        .throttle = r[0xbda], .brake = r[0xbd9]
    };
}

static unsigned speed_limit(const JSV10_2Machine *m, const RnrMods *mods, unsigned i) {
    const uint8_t *r = m->wram;
    int extra = i >= 2 && i < mods->driving && rnr_mods_race_active(mods, m);
    /* The speed setting does not apply in demos or Versus. */
    int scale_limit = r[0xbff] >= 1 && r[0xbff] <= 2 && !r[0x255] && !r[0x31c] &&
                      (extra || (i < r[0xbff] && !r[0xe25+i]));
    int adjustment = (int8_t)RNR_BUS_DATA(m->rom, 0x213e + r[0xc4d+i]);
    return rnr_vehicle_limit(r[0xee5+i], adjustment, scale_limit ? mods->speed_percent : 0);
}

static void steer(RnrVehicle *v, RnrDriveInput input, int air) {
#ifdef RNR_PHYSICS_CHECK
    if (v->speed && !air && !v->slip) {
        if (input.automatic) ++stats.bot;
        else if (input.sharp && (input.left || input.right)) ++stats.sharp;
    }
#endif
    rnr_vehicle_steer(v, input, air);
}

static void drive(const JSV10_2Machine *m, const RnrMods *mods, unsigned i,
                  RnrVehicle *v, RnrDriveInput input, unsigned limit) {
    const uint8_t *r = m->wram;
    unsigned planet = r[0x299];
    if (mods->circuit == RNR_SERIES_MODE && mods->series_busy) {
        const RnrRound *round = rnr_series_race(mods->series_round);
        if (round && round->track == r[0x13bf]) planet = rnr_series_planet(round->world, planet);
    }
    RnrHandling road = {
        .base_speed = r[0xee5+i], .limit = limit,
        .acceleration = r[0xee9+i], .grip = r[0xed7+i], .damping = r[0xedb+i],
        .boost = r[0xe5b+i], .airborne = r[0xc7e + i], .inhibit_grip = r[0xc93+i],
        .disabled = r[0xbef] || !r[0xedf+i],
        .drag = (int8_t)RNR_BUS_DATA(m->rom, 0x2146 + planet),
        .incline = (int8_t)r[0xc25+i], .road_level = r[0x1f41]
    };
    unsigned tile = r[0xc35+i];
    if (tile == 4 || tile == 5) {
        unsigned index = (tile - 4) * 32 + (v->heading >> 1);
        road.slope_x = (int8_t)RNR_BUS_DATA(m->rom, 0x101e + index);
        road.slope_y = (int8_t)RNR_BUS_DATA(m->rom, 0x102e + index);
    }
    rnr_vehicle_drive(v, input, road);
}

#ifndef RNR_PHYSICS_NATIVE
static void begin(const JSV10_2Machine *m, unsigned id, unsigned operation) {
    if (prediction.pending) ++stats.unpaired;
    prediction.id = id;
    prediction.pending = operation;
    prediction.car = read_car(m->wram, id);
}

static void integrate(const JSV10_2Machine *m, unsigned i) {
    const uint8_t *r = m->wram;
    begin(m, i, POSITION);
    RnrVehicle *v = &prediction.car;
    prediction.recovering = r[0xa1a+i];
    if (prediction.recovering) {
        ++stats.recovery;
        prediction.arrived = rnr_vehicle_recover(v, word(r+0xc5b+3*i), word(r+0xc67+3*i));
    }
    rnr_vehicle_integrate(v);
}

static void finish(const JSV10_2Machine *m, unsigned operation) {
    if (prediction.pending != operation) {
        ++stats.unpaired;
        return;
    }
    prediction.pending = NONE;
    unsigned i = prediction.id;
    const uint8_t *r = m->wram;
    const RnrVehicle *v = &prediction.car;
    compare(m, CAR, i, m->cpu.x);
    compare(m, VX, v->vx, (int8_t)r[0x80+i]);
    compare(m, VY, v->vy, (int8_t)r[0x84+i]);
    if (operation == DRIVE) {
        ++stats.drive[i];
        compare(m, SPEED, v->speed, (int8_t)r[0x48+i]);
        compare(m, HEADING, v->heading, r[0xc7a+i]);
        compare(m, TURN, v->turn_phase, r[0xc9f+i]);
        compare(m, POWER, v->power_phase, r[0xc97+i]);
        compare(m, GRIP, v->grip_phase, r[0xc9b+i]);
        compare(m, SLOPE, v->slope_phase, r[0xc72+i]);
        compare(m, SLIP, v->slip, r[0xcbd+i]);
    } else {
        ++stats.position[i];
        compare(m, X, v->x, coordinate(r + 0xdc + 3*i));
        compare(m, Y, v->y, coordinate(r + 0xee + 3*i));
        if (prediction.recovering) {
            compare(m, RECOVERY, prediction.arrived ? 0 : prediction.recovering, r[0xa1a+i]);
            if (prediction.arrived) compare(m, RECOVERY_TIMER, 4, r[0xed3+i]);
        }
    }
}

#else
/* Each handoff samples the uncommitted car fields at that instruction.
   No previously computed result is needed after a checkpoint restore.
   The instruction stream still supplies bus timing, register side effects,
   collision events and the final stores. Check the displaced values first. */
static void native_steer(JSV10_2Machine *m, const RnrMods *mods, unsigned i) {
    uint8_t *r = m->wram;
    RnrVehicle v = read_car(r, i);
    steer(&v, controls(m, mods, i), r[0xc7e + i]);
    compare(m, TURN, v.turn_phase, r[0xbce]);
    compare(m, HEADING, v.heading, r[0xbd8]);
    r[0xbce] = v.turn_phase;
    r[0xbd8] = v.heading;
    COUNT(steering_written);
}

static void native_drive(JSV10_2Machine *m, const RnrMods *mods, unsigned i) {
    uint8_t *r = m->wram;
    RnrVehicle v = read_car(r, i);
    /* Steering has already been committed. Recompute the normal limit
       because boost or airtime may have changed the scratch limit. */
    if (i == 0 && rnr_physics_test_consume(DRIVE)) v.vx = 24;
    drive(m, mods, i, &v, controls(m, mods, i), speed_limit(m, mods, i));
    compare(m, SLIP, v.slip, r[0xbf3]);
    compare(m, POWER, v.power_phase, r[0xbd3]);
    compare(m, SLOPE, v.slope_phase, r[0xb8f]);
    compare(m, GRIP, v.grip_phase, r[0xbcf]);
    compare(m, SPEED, v.speed, (int8_t)r[0xb94]);
    compare(m, VX, v.vx, (int8_t)r[0xbc0]);
    compare(m, VY, v.vy, (int8_t)r[0xbc1]);
    r[0xbf3] = v.slip;
    r[0xbd3] = v.power_phase;
    r[0xb8f] = v.slope_phase;
    r[0xbcf] = v.grip_phase;
    r[0xb94] = (uint8_t)v.speed;
    r[0xbc0] = (uint8_t)v.vx;
    r[0xbc1] = (uint8_t)v.vy;
    COUNT(drives_written);
}

static void native_recovery(JSV10_2Machine *m, unsigned i) {
    uint8_t *r = m->wram;
    RnrVehicle v = read_car(r, i);
    int arrived = rnr_vehicle_recover(&v, word(r + 0xc5b + 3*i), word(r + 0xc67 + 3*i));
    if (m->cpu.pc == 0xe4e8) {
        /* The earlier X comparison already matched. Select whether to
           clear recovery and start the landing timer. */
        compare(m, RECOVERY, arrived, !!(m->cpu.p & JS_P_Z));
        m->cpu.p = (uint8_t)((m->cpu.p & ~JS_P_Z) | (arrived ? JS_P_Z : 0));
    } else {
        int x = m->cpu.pc == 0xe51e;
        int velocity = x ? v.vx : v.vy;
        compare(m, x ? VX : VY, velocity, (int8_t)m->cpu.a);
        m->cpu.a = (uint16_t)((m->cpu.a & 0xff00) | (uint8_t)velocity);
    }
}

static void displacement(JSV10_2Machine *m, unsigned field, uint8_t *dst, int32_t delta) {
    uint32_t bits = (uint32_t)delta;
    compare(m, field, bits & 0xffffff, coordinate(dst) & 0xffffff);
    dst[0] = (uint8_t)bits;
    dst[1] = (uint8_t)(bits >> 8);
    dst[2] = (uint8_t)(bits >> 16);
}

static void native_position(JSV10_2Machine *m, unsigned i) {
    uint8_t *r = m->wram;
    RnrVehicle v = read_car(r, i);
    int32_t x = v.x, y = v.y;
    if (i == 0 && rnr_physics_test_consume(POSITION)) v.vx = 24;
    rnr_vehicle_integrate(&v);
    /* The same displacements also feed the follow camera. Write all three
       bytes before either the world or camera coordinate additions. */
    displacement(m, X, r + 0x50, v.x - x);
    displacement(m, Y, r + 0x53, v.y - y);
    COUNT(positions_written);
}
#endif

#ifdef RNR_PHYSICS_NATIVE
unsigned rnr_physics_object_step(JSV10_2Machine *m) {
    unsigned pc = m->cpu.pc;
    if (pc != 0x8078 && pc != 0x822a && pc != 0x8255 && pc != 0x8280) return 0;
#ifdef RNR_PHYSICS_CHECK
    /* Overrides need access to individual stores. */
    if (test_input) return 0;
#endif
    unsigned advanced = js_v10_2_object_span(m);
#ifdef RNR_PHYSICS_CHECK
    if (advanced) {
        object_batch[4] += advanced;
        if (pc == 0x8078) {
            int live = advanced == 4;
            ++object_batch[live ? 5 : 0];
            rnr_object_count_slot(live);
        } else {
            ++object_batch[pc == 0x822a ? 1 : pc == 0x8255 ? 2 : 3];
            rnr_object_count_axis(m,pc,advanced);
        }
    }
#endif
    return advanced;
}
#endif

/* Object routines share a bank with the active standings pass. Check
   their own branches and stores independently, including on a replay
   that starts partway through processing an occupied slot. */
static void object_step(JSV10_2Machine *m, const RnrMods *mods, unsigned pc) {
    if ((pc >= 0x8116 && pc <= 0x8139) || (pc >= 0x8227 && pc <= 0x828f) ||
        (pc >= 0x8387 && pc <= 0x841c) || (pc >= 0x85c2 && pc <= 0x85e4) ||
        (pc >= 0x8918 && pc <= 0x894a))
        rnr_object_motion_before_step(m,mods);
    if (pc >= 0x813a && pc <= 0x8904) rnr_object_hit_before_step(m,mods);
    if (pc == 0x807d || (pc >= 0x8297 && pc <= 0x8c6b)) rnr_object_life_before_step(m,mods);
    if ((pc >= 0x8660 && pc <= 0x86b2) || (pc >= 0x87e5 && pc <= 0x885d))
        rnr_object_spawn_before_step(m);
}

void rnr_physics_before_step(JSV10_2Machine *m, const RnrMods *mods, const uint8_t opponents[4]) {
    unsigned bank = m->cpu.pbr, pc = m->cpu.pc;
    if (bank != 0x80 && bank != 0x81 && bank != 0x92) return;
    if (m->cpu.e || m->scheduler.cpu_stop != JSV10_2_CPU_RUNNING ||
        m->scheduler.nmi_pending || m->scheduler.nmi_signal ||
        (m->scheduler.irq_source && !(m->cpu.p & JS_P_I))) return;
    /* The active field is ranked in bank 81. The finish sequence returns
       there after leaving the race loop to fill any unclaimed places. */
    if (bank != 0x80) {
        if (bank == 0x92) {
            if (m->wram[0x328] == 1 && pc >= 0xfb65 && pc <= 0xfb8a) rnr_lap_before_step(m);
        } else if (m->wram[0x328] == 1 && pc >= 0xc585 && pc <= 0xc594) rnr_lap_before_step(m);
        else if ((pc >= 0x89df && pc <= 0x8a26) ||
                 (pc >= 0xfcd9 && pc <= 0xfd54)) rnr_standings_before_step(m);
        else if (m->wram[0x328] == 1 && ((pc >= 0x80a5 && pc <= 0x8113) ||
                 (pc >= 0xc39f && pc <= 0xc3a5) || (pc >= 0xc46b && pc <= 0xc492)))
            rnr_damage_before_step(m,mods);
        if (bank == 0x81 && pc >= 0x807d && pc <= 0x8c6b && m->wram[0x328] == 1)
            object_step(m,mods,pc);
        return;
    }
    if (m->wram[0x328] != 1) return;
    unsigned i = m->cpu.x;
    if (pc == 0x8b12 && i < 4 && opponents[i] && rnr_physics_automatic(m,mods,i))
        rnr_opponent_drive(m,i,opponents[i]);
    if ((pc >= 0xfd22 && pc <= 0xfe4a) || (pc >= 0x9b5c && pc <= 0x9bb5) ||
        (pc >= 0xa457 && pc <= 0xabc4)) rnr_contact_before_step(m);
    if (pc == 0x9339 || (pc >= 0x9ae6 && pc <= 0x9b50) || pc == 0x9bd0 ||
        (pc >= 0x9d6c && pc <= 0x9d7c)) rnr_elevation_before_step(m);
    if (pc >= 0xb115 && pc <= 0xb34d) rnr_bot_before_step(m);
    else if (pc >= 0xb3b8 && pc <= 0xb559) rnr_rival_before_step(m,mods);
    else if (pc == 0xaf63 || pc == 0x9083 || (pc >= 0xb65a && pc <= 0xb694) ||
             (pc >= 0xf8b0 && pc <= 0xf8ce)) rnr_navigation_before_step(m,mods);
    else if ((pc >= 0xb5e0 && pc <= 0xb656) || (pc >= 0xb75a && pc <= 0xb7af) ||
        pc == 0x92c3) rnr_lap_before_step(m);
    else if (pc >= 0x9351 && pc <= 0x9361) rnr_standings_before_step(m);
    else if ((pc >= 0x9a6d && pc <= 0x9adc) || (pc >= 0xbc65 && pc <= 0xbc7d) ||
             pc == 0xbd15) rnr_finish_before_step(m,mods);
    if ((pc >= 0x9403 && pc <= 0x9667) || (pc >= 0xbb77 && pc <= 0xbbd0))
        rnr_object_spawn_before_step(m);
    if ((pc >= 0xd1cd && pc <= 0xd1e6) || (pc >= 0x95d5 && pc <= 0x95de) ||
        (pc >= 0xbb1f && pc <= 0xbb92))
        rnr_object_life_before_step(m,mods);
    /* Hazard tiles pass through both the pickup scanner and damage logic. */
    if ((pc >= 0xddf2 && pc <= 0xe0a2) || (pc >= 0xe264 && pc <= 0xe2b9))
        rnr_pickup_before_step(m,mods);
    if ((pc >= 0x9a34 && pc <= 0x9a69) || (pc >= 0xdf57 && pc <= 0xdfa1) ||
        (pc >= 0xfe5c && pc <= 0xfe76) || (pc >= 0xff17 && pc <= 0xff24))
        rnr_damage_before_step(m,mods);
    else if ((pc >= 0x9935 && pc <= 0x9a31) || (pc >= 0x9f07 && pc <= 0x9fff) ||
             pc == 0xe565) rnr_respawn_before_step(m,mods);
#ifdef RNR_PHYSICS_CHECK
    /* Count branches actually reached, including fractional no-op ticks.
       Some of these execute with a temporary X register. */
    switch (m->cpu.pc) {
    case 0x8f07: ++stats.throttle; return;
    case 0x8e8b: ++stats.brake; return;
    case 0x8ec5: ++stats.coast; return;
    case 0x8e65: ++stats.boost; return;
    case 0x8ef5: ++stats.air; return;
    }
#endif
#ifdef RNR_PHYSICS_NATIVE
    if (i >= 4) return;
    switch (m->cpu.pc) {
    case 0x8b5b: native_steer(m, mods, i); break;
    case 0x8b92: {
        unsigned limit = speed_limit(m, mods, i);
        compare(m, LIMIT, limit, m->wram[0xbd4]);
        m->wram[0xbd4] = (uint8_t)limit;
        COUNT(limits_written);
        break;
    }
    case 0x8ba7: native_drive(m, mods, i); break;
#ifdef RNR_PHYSICS_CHECK
    case 0x8bce: ++stats.drive[i]; break;
    case 0xe3e8: if (m->wram[0xa1a+i]) ++stats.recovery; break;
    case 0xe477: ++stats.position[i]; break;
#endif
    case 0xe4e8: case 0xe51e: case 0xe556: native_recovery(m, i); break;
    case 0xe44d: native_position(m, i); break;
    }
#else
    switch (m->cpu.pc) {
    case 0x8b58:
        if (i < 4) {
            begin(m, i, DRIVE);
            RnrDriveInput input = controls(m, mods, i);
            steer(&prediction.car, input, m->wram[0xc7e + i]);
            prediction.limit = speed_limit(m, mods, i);
            drive(m, mods, i, &prediction.car, input, prediction.limit);
        }
        break;
    case 0x8b92:
        if (prediction.pending == DRIVE)
            compare(m, LIMIT, prediction.limit, m->wram[0xbd4]);
        break;
    case 0x8bce: finish(m, DRIVE); break;
    case 0xe3e8: if (i < 4 && (m->wram[0xa1a+i] || m->wram[0xedf+i])) integrate(m, i); break;
    case 0xe477: finish(m, POSITION); break;
    }
#endif
}
