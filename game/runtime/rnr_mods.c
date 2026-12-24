#include "rnr_mods.h"
#include "rnr_inventory.h"
#include "rnr_models.h"
#include "rnr_rom_audit.h"
#include "rnr_gameplay.h"
#include "rnr_roster.h"
#include <stddef.h>
#include <string.h>

#ifdef RNR_LIBRARY
#include "rnr_fleet.h"
#include "rnr_tour.h"
_Static_assert(offsetof(RnrMods, career_requests) == 112, "Keep existing rollback slot layout");
_Static_assert(offsetof(RnrMods, bonus) == 132, "Keep existing rollback bonus offset");
#endif

int rnr_mods_set_race(RnrMods *mods, int circuit, int speed_percent, int jet_skips) {
    if ((jet_skips && (jet_skips < 2 || jet_skips > 6)) ||
        !rnr_mods_set(mods, circuit, speed_percent)) return 0;
    if (mods->jet_skips != jet_skips) mods->jet_active = 0;
    mods->jet_skips = (uint8_t)jet_skips;
    return 1;
}

int rnr_mods_set(RnrMods *mods, int circuit, int speed_percent) {
    int allowed = circuit >= 0 && circuit <= 4;
    if (circuit > RNR_STOCK_LAST) allowed = rnr_known_course((unsigned)circuit);
#ifdef RNR_LIBRARY
    if (circuit == RNR_SERIES_MODE) allowed = rnr_series_race(0) != NULL;
#endif
    if (!mods || !allowed ||
        (speed_percent != 75 && speed_percent != 100 && speed_percent != 110))
        return 0;
    mods->circuit = (uint8_t)circuit;
    mods->speed_percent = (uint8_t)(speed_percent == 100 ? 0 : speed_percent);
    return 1;
}

static uint16_t driver_mask(uint16_t mask) {
    /* Ignore Start/Select. The pause menu only has room for two players. */
    mask &= 0xcff0u;
    if ((mask & 0x0300u) == 0x0300u) mask &= 0xfcffu;
    if ((mask & 0x0c00u) == 0x0c00u) mask &= 0xf3ffu;
    return mask;
}

int rnr_mods_set_drivers(RnrMods *mods, int seats, uint16_t p3, uint16_t p4) {
    unsigned i;
    if (!mods || seats < 2 || seats > 4) return 0;
    mods->seats = (uint8_t)(seats == 2 ? 0 : seats);
    for (i = 0; i < 2; ++i) {
        uint16_t next = i + 2u < mods->seats ? driver_mask(i ? p4 : p3) : 0;
        if (i + 2u >= mods->seats) {
            mods->pickup[i + 2u].ticks = 0;
            mods->jet_active &= (uint8_t)~(1u << (i + 2u));
        }
        /* A race tick spans several video frames. Keep taps until the game
           consumes them, just like the SNES edge accumulators at $034D. */
        if (i + 2u < mods->seats)
            mods->pressed[i] |= (uint16_t)(next & ~mods->pad[i]);
        else
            mods->pressed[i] = 0;
        mods->pad[i] = next;
    }
    return 1;
}

int rnr_mods_set_profile(RnrMods *mods, int car_index, int hero, int model,
                         unsigned upgrades) {
    RnrDriverProfile *profile;
    unsigned i;
    if (!mods || car_index < 2 || car_index > 3 || (model != -1 && !rnr_model_valid(model))) return 0;
    profile = &mods->profile[car_index - 2];
    if (model == -1) {
        profile->enabled = 0;
        return 1;
    }
    if (hero < 0 || (unsigned)hero >= rnr_roster_size(mods) || upgrades > 0x1ffffu) return 0;
    for (i = 8; i <= 14; i += 3)
        if (((upgrades >> i) & 7u) == 7u) return 0;
    profile->enabled = 1;
    profile->hero = (uint8_t)hero;
    profile->model = (uint8_t)model;
    profile->upgrades = upgrades;
    return 1;
}

static int two_player_career(const uint8_t *r) {
    return r[0x0bff] == 2 && !r[0x0255] && !r[0x031c] && !r[0x0f0e] && !r[0x033b];
}

/* The career UI operates on two profiles. Save P2 after its last store,
   lend that slot to each extra driver in turn, then restore P2 before
   the password generator, race setup or scoring code can see the slot.
   No third index is passed to a two-entry game table. */
static const uint16_t menu_fields[] = {
    0x29d,0x213,0x2a1,0x2a3, /* hero, announcer, vehicle and paint */
    0xdf7,0xdfb,0xdff,0xe03, /* parts */
    0xe34,0xe38,0xe3c,       /* equipment */
    0xe70,0xe74,0xe78,0xe7c,0xe80,0xe84,0xe88,0xe8c,
    0xe0a,0xe0b,0xe0c,0xe0d, /* packed BCD balance */
    0x2a9,0x2ae,0x2af        /* division and career points */
};

static int taken(const RnrMenus *u, unsigned field, uint8_t value) {
    unsigned i;
    for (i = 1; i < u->turn; ++i)
        if (u->bank[i-1][field] == value) return 1;
    return 0;
}

static void next_menu(RnrMenus *u, JSV10_2Machine *m, unsigned phase, uint16_t again) {
    uint8_t *r = m->wram;
    unsigned i, next = u->turn ? u->turn + 1u : 2u;
    unsigned out = u->turn ? u->turn - 1u : 0;
    if (u->phase != phase || r[0x33c] != 1) return;
    for (i = 0; i < sizeof(menu_fields)/sizeof(menu_fields[0]); ++i)
        u->bank[out][i] = r[menu_fields[i]];
    if (phase == 1 && !u->turn)
        for (i = 1; i < u->count - 1u; ++i)
            memcpy(u->bank[i], u->bank[0], sizeof(u->bank[0]));
    if (next < u->count) {
        u->turn = (uint8_t)next;
        /* Use a free showroom color, including P1/P2's custom choices. */
        if (phase == 2) {
            static const uint8_t paints[] = {5, 3, 2, 4, 0};
            for (i = 0; i < sizeof(paints); ++i) {
                if (paints[i] != r[0x2a2] && !taken(u, 3, paints[i])) {
                    u->bank[next-1][3] = paints[i];
                    break;
                }
            }
        }
        if (again) m->cpu.pc = again; /* repeat the JSR, with its original stack depth */
    } else {
        u->turn = 0;
        u->phase = phase == 3 ? 0 : (uint8_t)(phase + 1);
        next = 1;
    }
    for (i = 0; i < sizeof(menu_fields)/sizeof(menu_fields[0]); ++i)
        r[menu_fields[i]] = u->bank[next-1][i];
    ++u->revision;
}

void rnr_menu_rotate(RnrMenus *u, JSV10_2Machine *m, unsigned phase) {
    if (u->count > 2 && u->count <= 4) next_menu(u,m,phase,0);
}

static void menu_step(RnrMenus *u, JSV10_2Machine *m) {
    uint8_t *r = m->wram;
    JSCPU *cpu = &m->cpu;
    unsigned i;
    if (u->count < 3 || u->count > 4 || u->turn >= u->count || u->turn == 1 ||
        !two_player_career(r)) return;
    switch (cpu->pc) {
    case 0xacc2: next_menu(u, m, 1, 0xacb3); return;
    case 0xace1: next_menu(u, m, 2, 0xacd7); return;
    case 0xace4: u->phase = 3; return;
    case 0xad03: next_menu(u, m, 3, 0xacf6); return;
    case 0x8eae: /* the dealer already checks the other native driver's paint */
        for (i = 1; i < u->count; ++i) {
            if (i == (u->turn ? u->turn : 1u)) continue;
            if (rnr_model_valid(u->bank[i-1][2]) && u->bank[i-1][3] == r[0x88]) cpu->p |= JS_P_Z;
        }
        return;
    }
    if (!u->turn) return;
    switch (cpu->pc) {
    case 0xa5a0: case 0x8d91: case 0xb190: /* PLAYER n */
        cpu->a = (uint16_t)(0x31 + u->turn);
        break;
    case 0xdea2: /* division screen's second score label */
        if (r[4] == 0xd5 && r[5] == 0xea && cpu->a == 0x32)
            cpu->a = (uint16_t)(0x31 + u->turn);
        break;
    case 0xa61f: case 0x8cdf: case 0xaf6e:
        cpu->pc += 3; /* skip the transient, baked-in PLAYER 2 sprite */
        break;
    case 0xa5ec:
        for (i=0; i<6; ++i)
            if (i != r[0x29c] && !taken(u, 0, (uint8_t)i)) break;
        cpu->a = (uint16_t)i;
        break;
    case 0xa902: case 0xa94d: /* keep the native skip-taken-hero behavior */
        if (taken(u, 0, (uint8_t)cpu->a)) cpu->p |= JS_P_Z;
        break;
    }
}

int rnr_mods_set_points(RnrMods *mods, int p3, int p4) {
    /* The longest division has 14 races at four points per win. */
    if (!mods || p3 < 0 || p3 > 56 || p4 < 0 || p4 > 56) return 0;
    mods->points[0] = (uint8_t)p3;
    mods->points[1] = (uint8_t)p4;
    return 1;
}

/* Do not award a trophy to a driver left over from an earlier grid. */
static int has_race_hero(const RnrMods *mods, const JSV10_2Machine *m, unsigned car) {
    unsigned hero = m->wram[0x029cu + car];
    return hero < rnr_roster_size(mods) && m->rom && m->rom_size == JSV10_2_ROM_SIZE &&
           m->wram[0x020cu + car] == rnr_voice(m, hero);
}

#if defined(_WIN32) && !defined(RNR_LIBRARY)
/* The desktop launcher uses the cartridge's scene controller. Reserve the
   same empty WRAM page as the browser scene record so the schedule also
   survives a Windows snapshot. Earlier snapshots have no such tag. */
enum { DESKTOP_CAREER = 0x1fd00 };
static int single_world(const uint8_t *r) {
    return !memcmp(r+DESKTOP_CAREER,"RNR2",4);
}
#endif

static void career_step(RnrMods *mods, JSV10_2Machine *m) {
    const uint8_t *r = m->wram;
    uint8_t target = r[0x02ab];
    /* A loaned P2 slot must not obscure P2's qualification or trophy. */
    unsigned second = mods->menus.turn ? mods->menus.bank[0][23] : r[0x02a9];
    if (rnr_roster_career(r)) {
#if defined(_WIN32) && !defined(RNR_LIBRARY)
        if (m->cpu.pc == 0xac96 && r[0x31b] == 1) {
            memcpy(m->wram+DESKTOP_CAREER,"RNR2",4);
            m->wram[0x29a] = 0;
        }
        /* The original promotion just advanced the planet and flipped
           back to B. Stay on the last division for the new world. */
        if (m->cpu.pc == 0xc985 && single_world(r)) m->wram[0x29a] = 0;
#endif
#ifdef RNR_LIBRARY
        if (rnr_tour_state.mode) {
            /* Complete whole divisions on tour. Prevent early exits and
               keep every seat at automatic review, including solo or a
               two-driver team that missed the normal qualifying score. */
            switch (m->cpu.pc) {
            case 0xc690: case 0xc6f5:
                if (m->cpu.pc == 0xc6f5 && r[0x2aa] == 0xff) m->cpu.p |= JS_P_C;
                else m->cpu.p &= (uint8_t)~JS_P_C;
                return;
            case 0xc8c8: case 0xc8d2:
                /* A password may start a tour near the end of the career.
                   Use the native replay path on that difficulty's last
                   division. It resets only division scores and the local
                   race index, preserving every seat and the tour calendar. */
                if (!r[0x29a] && r[0x336] < 3 &&
                    r[0x299] == RNR_BYTE(m->rom, 0xd9a3u + r[0x336], RNR_DIRECT)) {
                    m->cpu.pc = 0xc90a;
                    return;
                }
                m->cpu.p |= JS_P_C;
                return;
            case 0xc99f: case 0xc9a7:
            case 0xc94d: case 0xc95d:
                m->cpu.p |= JS_P_C;
                return;
            }
        }
        if (m->cpu.pc == 0xac96 && r[0x31b] == 1)
            mods->series_busy = mods->series_round = 0;
#endif
        /* The generated code cannot run the planet flyover interrupt.
           Retain the same path after either driver advances alone. */
        if (!r[0x029a] && r[0x0299] < RNR_PLANETS) {
            if (m->cpu.pc == 0xcf6d) m->cpu.pc = 0xcf69;
            if (m->cpu.pc == 0xd899 && r[0x026f] < rnr_roster_size(mods)) {
                m->wram[0x0356] = 0;
                m->cpu.pc = 0xd8a3;
            }
        }
    }
    if (!two_player_career(r)) return;
    switch (m->cpu.pc) {
    case 0xac96: /* After player count and difficulty, before the driver menu. */
        if (r[0x031b] == 1) {
            ++mods->career_requests;
            mods->points[0] = mods->points[1] = 0;
        }
        break;
    case 0xc913: /* Replay division. */
    case 0xc96b: /* Advance division. */
        /* The game has just cleared both original scores in either case. */
        ++mods->division_resets;
        mods->points[0] = mods->points[1] = 0;
        break;
    case 0xd883: {
        /* STY $026F selects the ending hero before the final division's
           scores reset. As with P1 and P2, the earlier seat wins ties. */
        unsigned car;
        unsigned best = r[0x02a8] > second ? r[0x02a8] : second;
        if (mods->menus.turn) m->cpu.y = second > r[0x02a8] ? mods->menus.bank[0][0] : r[0x29c];
        for (car = 2; car < mods->seats; ++car) {
            if (mods->points[car - 2] > best && has_race_hero(mods, m, car)) {
                best = mods->points[car - 2];
                m->cpu.y = r[0x029cu + car];
            }
        }
        break;
    }
    case 0xc690: case 0xc6f5: /* Manual advance and its requirements screen. */
    case 0xc8d2:              /* Automatic review after the last race. */
    case 0xc99f: case 0xc9a7: /* Skip the solo continuation prompt. */
    case 0xc94d: case 0xc95d: /* Retain both original drivers. */
        /* Each branch immediately follows CMP $02AB. Grant the same
           qualifying carry to all drivers without changing any score. */
        if (mods->seats >= 3 && target &&
            (r[0x02a8] >= target || second >= target ||
             mods->points[0] >= target || (mods->seats == 4 && mods->points[1] >= target)))
            m->cpu.p |= JS_P_C;
        break;
    }
}

static void trophy_step(RnrMods *mods, JSV10_2Machine *m) {
    const uint8_t *r = m->wram;
    JSCPU *cpu = &m->cpu;
    if (!rnr_roster_career(r) || r[0x0299] != RNR_PLANETS || r[0x026f] >= rnr_roster_size(mods)) return;
    rnr_roster_trophy(mods,m);
    if (cpu->p & (JS_P_M | JS_P_X)) return;
    /* Use the game's Hall of Heroes scene for all career difficulties.
       It reads the winning hero at $026F. Avoid the interplanetary montage
       and its missing window IRQ, and the unsupported warm audio reset. */
    switch (cpu->pc) {
    case 0xf593: cpu->pc = 0xf610; break; /* load trophy and hero graphics */
    case 0xf619:
        cpu->a = 0xa8; /* Hall of Heroes caption */
        cpu->pc = 0xf61e;
        break;
    case 0xfd35: cpu->a = 15; break; /* allow the caption to reach the screen */
    case 0xfd38:
        ++mods->trophy_requests;
        cpu->p |= JS_P_M | JS_P_X;
        cpu->x &= 0xffu;
        cpu->y &= 0xffu;
        cpu->pc = 0xf5b2; /* native end loop, with interrupts still enabled */
        break;
    }
}

int rnr_mods_grid_profile(const RnrMods *mods, JSV10_2Machine *m, unsigned car) {
    uint8_t *r = m->wram;
    const RnrDriverProfile *p;
    unsigned i;
    if (car < 2 || car >= 4 || car >= mods->seats || !two_player_career(r) ||
        r[0x0e25] || r[0x0e26] || r[0x0e25u + car] != 1 ||
        r[0x0e31] != car + 2u || r[0x0e32] != car - 2u ||
        !m->rom || m->rom_size != JSV10_2_ROM_SIZE) return 0;
    p = &mods->profile[car - 2];
    if (!p->enabled || !rnr_model_valid(p->model)) return 0;

    /* Use the chosen paint and advance the two opponent counters exactly
       as the ordinary $80:8A68 setup does, even if only P3 is customized. */
    r[0x02a2u + car] = car < mods->menus.count ? mods->menus.bank[car-1][3] :
                         RNR_BYTE(m->rom, 0x2168u + r[0x0e31], RNR_DIRECT);
    ++r[0x0e31];
    ++r[0x0e32];
    r[0x029cu + car] = p->hero;
    r[0x020cu + car] = rnr_voice(m, p->hero);
    r[0x0df2u + car] = p->model;
    for (i = 0; i < 4; ++i)
        r[0x0df6u + 4u * i + car] = (uint8_t)((p->upgrades >> (2u * i)) & 3u);

    /* P3/P4 buy by button but the race stores charges by equipment ID.
       Apply the model before doubling oil. Fleet seats get their final
       design in rnr_fleet_grid, as they do on older career replays. */
    for (i = 0; i < 3; ++i) {
        unsigned id = RNR_BYTE(m->rom, 0x21b1u + 5u * i + rnr_chassis(p->model), RNR_DIRECT);
        unsigned type = rnr_equip_decode(i,id);
#ifdef RNR_LIBRARY
        type = rnr_model_gear(p->model,i,type);
#endif
        if (type >= RNR_EQUIPMENT_COUNT) return 0;
        r[0x0e33u + 4u * i + car] = (uint8_t)rnr_equip_encode(i,type);
    }
    for (i = 0; i < 3; ++i) {
        unsigned type = rnr_equip_decode(i,r[0x0e33u + 4u * i + car]);
        unsigned count = 1u + ((p->upgrades >> (8u + 3u * i)) & 7u);
#ifdef RNR_LIBRARY
        unsigned limit = rnr_dealer_capacity(car,p->model,i);
        if (count > limit) count = limit;
#endif
        r[0x0e6fu + 4u * rnr_stock_index(r,car,type) + car] = (uint8_t)(type == 2u ? 2u * count : count);
    }

    return 1;
}

static void init_profile(const RnrMods *mods, JSV10_2Machine *m) {
    /* Take the existing human setup branch at $80:8A51. $80:8ACE sets
       health, $92:E593 computes vehicle performance, and $81:ABBC applies
       hero bonuses. The original palette and sprite loaders use the model. */
    if (rnr_mods_grid_profile(mods,m,m->cpu.x)) m->cpu.p |= JS_P_Z;
}

void rnr_mods_release_drivers(RnrMods *mods) {
    if (!mods) return;
    mods->pad[0] = mods->pad[1] = 0;
    mods->pressed[0] = mods->pressed[1] = 0;
}

int rnr_mods_race_active(const RnrMods *mods, const JSV10_2Machine *m) {
    const uint8_t *r;
    if (!mods || !m) return 0;
    r = m->wram;
    /* $80:BA3D enters the race loop and $80:BD15 leaves it. Reject single
       player, demos, recorded input, VS and the solo second-player mode. */
    return r[0x0328] == 1 && two_player_career(r) && !r[0x0e25] && !r[0x0e26];
}

static void equip_driver(uint8_t *ram, unsigned car) {
    /* On Rookie the two CPU cars start with zero uses. Match an unupgraded
       human's allowance. $81:8054 doubles type 2 for P1/P2 only, so store
       that capacity directly for P3/P4. Never refill on a seat toggle. */
    unsigned i;
    for (i = 0; i < 3; ++i) {
        unsigned type = ram[0x0e33u + 4u * i + car] + (i == 2u ? 6u : 0u);
        unsigned slot = 4u * type + car;
        if (type >= 8u || ram[0x0e6fu + slot]) continue;
        ram[0x0e6fu + slot] = (uint8_t)(type == 2u ? 2u : 1u);
        if (!ram[0x0e91u + slot]) ram[0x0e91u + slot] = ram[0x0e6fu + slot];
    }
}

static void add_bonus(RnrMods *mods, const JSV10_2Machine *m) {
    unsigned car = m->cpu.a & 0xffu;
    /* Both the pickup and knockout routines have the credited driver in A
       immediately before skipping the two non-career wallets. */
    if (car >= 2u && car < mods->driving && rnr_mods_race_active(mods, m))
        mods->bonus[car - 2u] += 1000u;
}

static void lap_bonus(RnrMods *mods, uint8_t *r, unsigned car) {
    unsigned other;
    /* $80:B695 skips opponents. Match its 8-bit checkpoint difference and
       per-car once-only flag, without indexing past the two SNES wallets. */
    if (r[0x0ef5u + car]) return;
    for (other = 0; other < 4; ++other) {
        uint8_t lead = (uint8_t)(r[0x0c41u + car] - r[0x0c41u + other]);
        if (lead >= 16u && lead < 128u) {
            r[0x0ef5u + car] = 1;
            mods->bonus[car - 2u] += 5000u;
            break;
        }
    }
}

static void driver_step(RnrMods *mods, JSV10_2Machine *m) {
    JSCPU *cpu = &m->cpu;
    uint8_t *ram = m->wram;
    unsigned car = cpu->x;
    uint16_t mask;
    if (cpu->pc == 0xaf4cu) {
        /* This routine also runs once during setup, before $0328 becomes 1.
           Discard menu taps and leave all setup and car selection unchanged. */
        if (!rnr_mods_race_active(mods, m)) {
            mods->driving = 0;
            mods->pressed[0] = mods->pressed[1] = 0;
            return;
        }
        if (!ram[0x0bfe]) {
            for (car = 2; car < mods->seats; ++car) equip_driver(ram, car);
            mods->driving = mods->seats;
        }
        return;
    }
    if (!mods->driving || !rnr_mods_race_active(mods, m)) return;
    if (cpu->pc == 0xbc98u) {
        /* Return from the native pause screen. Mirror P1/P2 tap clearing. */
        mods->pressed[0] = mods->pressed[1] = 0;
        return;
    }
    if (cpu->pc == 0x9aa7u) {
        /* BNE after the original OR of P1/P2 laps remaining. Keep waiting
           while an extra human still has a lap left. Dropping a seat at
           the next dispatch hands the car back to the original AI. */
        if (ram[0x0ef3] || (mods->driving == 4u && ram[0x0ef4]))
            cpu->p &= (uint8_t)~JS_P_Z;
        return;
    }
    if (car < 2 || car >= mods->driving) return;
    switch (cpu->pc) {
    case 0xf973: case 0xf9ba: case 0xfb88:
        /* Admit the extra human seats to the stock SFX and name queues.
           The native mute, busy and single-view checks still apply. */
        if (!ram[0x32e]) cpu->p &= (uint8_t)~JS_P_C;
        break;
    case 0xb695:
        lap_bonus(mods, ram, car);
        break;
    case 0xaf63: /* human control */
    case 0xaf73: /* use the third pad path also for P4, never consume P1 */
    case 0x9083: /* human steering */
    case 0xb3bb: /* skip automatic actions */
    case 0xb501:
        /* The original BEQ already has a human path. Leave the CPU flags
           in WRAM intact so the navigation state stays ready for handoff. */
        cpu->p |= JS_P_Z;
        break;
    case 0xafc9: /* held input */
    case 0xb029: /* new presses */
        mask = mods->pad[car - 2];
        if (cpu->pc == 0xb029u) {
            mask = mods->pressed[car - 2];
            mods->pressed[car - 2] = 0;
        }
        /* Both original handlers take the high byte in A and low in Y.
           They handle braking, steering, shoulder turns and all actions. */
        cpu->a = (uint16_t)((cpu->a & 0xff00u) | (mask >> 8));
        cpu->y = mask & 0xffu;
        break;
    }
}

#ifdef RNR_LIBRARY
/* The career planet still determines opponents, shops, qualifying points,
   stock pickup counts and promotion. Override only terrain consumers, after
   each has read $0299. Every new index is in the original range 0..5. */
void rnr_series_step(RnrMods *mods, JSV10_2Machine *m) {
    JSCPU *cpu = &m->cpu;
    if (cpu->e || m->scheduler.nmi_pending || m->scheduler.nmi_signal ||
        (m->scheduler.irq_source && !(cpu->p & JS_P_I))) return;
    uint8_t *r = m->wram;
    if (!mods->series_busy) return;
    const RnrRound *round = rnr_series_race(mods->series_round);
    if (!round || !rnr_roster_career(r) || r[0x299] >= 6) return;
    unsigned width = cpu->p & (JS_P_M | JS_P_X);
    if (cpu->pbr == 0x80 && width == (JS_P_M | JS_P_X)) {
        if (cpu->pc == 0x80b3) {
            /* The compressed resource selector is in A. Pass only real
               library IDs to the loader, never a user-defined ID. */
            if (round->track <= RNR_STOCK_LAST) {
                r[0x13bf] = round->track;
                js_op_load_a(cpu, round->track, 8);
            }
            return;
        }
        if (cpu->pc == 0x80b7) {
            if (round->track > RNR_STOCK_LAST &&
                !rnr_install_course(rnr_series_course(round->track), r)) return;
            if (r[0x13bf] == round->track) r[0x1f40] = round->laps;
            return;
        }
    }
    if (!round->world || r[0x13bf] != round->track) return;
    uint16_t planet = (uint16_t)rnr_series_planet(round->world, r[0x299]);
    if (cpu->pbr == 0x92) {
        if (cpu->pc == 0xe5f5 && width == (JS_P_M | JS_P_X))
            js_op_load_y(cpu, planet, 8); /* tire and cornering modifiers */
        if (cpu->pc == 0xf4e9 && !width) js_op_load_a(cpu, planet, 16); /* snow */
    } else if (cpu->pbr == 0x80) {
        if (cpu->pc == 0x8923 && !width) js_op_load_a(cpu, planet, 16); /* palette cycles */
        if (width != (JS_P_M | JS_P_X)) return;
        switch (cpu->pc) {
        case 0xc1fb: /* scenery and road templates */
        case 0xc25b: /* hazard effect selector */
            js_op_load_x(cpu, planet, 8);
            break;
        case 0xc204: js_op_load_a(cpu, planet, 8); break; /* dictionaries, palette and patterns */
        case 0x8cb9: js_op_load_y(cpu, planet, 8); break; /* driving surface response */
        }
    }
}
#endif

static void jet_shortcut(RnrMods *mods, JSV10_2Machine *m) {
    uint8_t *r = m->wram;
    /* On return from the lap routine X can belong to the AI. */
    unsigned car = m->cpu.pc == 0x92bd ? r[0xbd0] : m->cpu.x;
    if (car >= 4) return;
    uint8_t bit = (uint8_t)(1u << car);
    unsigned model = r[0xdf2 + car];
    if ((model != 2 && model != 3) || r[0x328] != 1 || !rnr_roster_career(r) ||
        !(car < r[0xbff] || (r[0xbff] == 2 && car < mods->driving)) ||
        !r[0xedf + car] || r[0xc82 + car]) {
        mods->jet_active &= (uint8_t)~bit;
        return;
    }
    if (m->cpu.pc == 0x9917) {
        /* DEC $0EAD,X runs only on a successful Jump Jets activation. */
        if (r[0xead + car] && r[0xef1 + car]) mods->jet_active |= bit;
        return;
    }
    if (!(mods->jet_active & bit)) return;
    if (m->cpu.pc == 0x92bd) {
        /* $0BC2 is this tick's air flag. Keep the landing check, then
           expire before a bounce, a new lap or the next grounded step. */
        if (!r[0xbc2] || r[0xbe1] != r[0xef1 + car])
            mods->jet_active &= (uint8_t)~bit;
        return;
    }
    unsigned next = r[0xc55], cell = r[0xb9f];
    if (cell == r[0xc31 + car] || (!r[0xbc2] && !r[0xc7e + car])) return;
    for (unsigned skip = 0; skip <= mods->jet_skips && next + skip < 15; ++skip) {
        unsigned gate = r[0xdb5 + next + skip];
        if (gate == 0xff) break;
        if (gate != cell) continue;
        if (skip < 2) return;
        /* Pre-credit only the bypassed gates. The original $80:B767
           awards the visited gate and updates timing and wrong-way state.
           One extended gap per charge, never wrap across the finish. */
        r[0xc55] = (uint8_t)(next + skip);
        r[0xc41 + car] += (uint8_t)skip;
        mods->jet_active &= (uint8_t)~bit;
        return;
    }
}

void rnr_mods_apply(RnrMods *mods, JSV10_2Machine *m) {
    uint8_t *ram = m->wram;
    unsigned players = ram[0x0bff];
    unsigned width = m->cpu.p & (JS_P_M | JS_P_X);
    /* js_v10_2_step services interrupts before executing an instruction.
       Count events and consume presses only when the instruction runs. */
    if (m->cpu.e || m->scheduler.nmi_pending || m->scheduler.nmi_signal ||
        (m->scheduler.irq_source && !(m->cpu.p & JS_P_I))) return;
    if (!width && m->cpu.pbr == 0x81u && m->cpu.pc == 0xde00u) {
        /* Tick alongside the original two message timers, even when the
           browser skips a frame. Repainting a paused race never ticks. */
        for (unsigned i = 0; i < 4; ++i)
            if (mods->pickup[i].ticks) --mods->pickup[i].ticks;
        return;
    }
    if (!width && m->cpu.pbr == 0x80u && m->cpu.pc == 0xe285u) {
        /* The removal routine has the consumed tile in A before clearing
           both halves. Ignore hazards, CPU drivers and non-career races. */
        unsigned car = ram[0xbd0], tile = m->cpu.a & 0x3feu;
        if (tile >= 0x3fau && car < 4 && ram[0x328] == 1 && rnr_roster_career(ram) &&
            (car < players || (players == 2 && car < mods->driving))) {
            mods->pickup[car].tile = (uint16_t)tile;
            mods->pickup[car].ticks = 60;
            rnr_roster_pickup(mods, m, car, tile);
        }
        return;
    }
    if (mods->assets && mods->assets->gameplay) rnr_gameplay_step(mods->assets->gameplay, m);
#ifdef RNR_LIBRARY
    if ((m->cpu.pbr == 0x80u && (m->cpu.pc == 0x8ad4u || m->cpu.pc == 0xe086u)) ||
        (m->cpu.pbr == 0x92u && m->cpu.pc == 0xe5f2u) ||
        (m->cpu.pbr == 0x81u && m->cpu.pc == 0x8e32u)) rnr_fleet_step(mods, m);
#endif
    if (m->cpu.pbr == 0x9fu) {
        trophy_step(mods, m);
        return;
    }
    if (m->cpu.pbr == 0x81u) {
        if (mods->menus.count) menu_step(&mods->menus, m);
        if ((m->cpu.pc >= 0xa801 && m->cpu.pc <= 0xbfea) || m->cpu.pc == 0xdeaf)
            rnr_roster_menu(mods, m);
#ifdef RNR_LIBRARY
        if (m->cpu.pc == 0xabebu) rnr_fleet_step(mods, m);
#endif
        if (width == (JS_P_M | JS_P_X)) {
            career_step(mods, m);
        } else if (m->cpu.pc == 0x80cau && width == JS_P_M) {
            add_bonus(mods, m);
        } else if (width == 0) {
            rnr_roster_podium(mods,m);
        }
        return;
    }
    if (m->cpu.pbr != 0x80u || width != (JS_P_M | JS_P_X)) return;
    if (mods->jet_skips && (m->cpu.pc == 0x9917u || m->cpu.pc == 0xb767u || m->cpu.pc == 0x92bdu)) {
        jet_shortcut(mods, m);
        return;
    }
    if (m->cpu.pc == 0x80b7u) {
        /* Finish the timed load with a valid stock index. Only now can an
           extra course take over, before the grid, scenery and HUD read it. */
        if (!rnr_roster_career(ram)) return;
#ifdef RNR_LIBRARY
        if (mods->circuit > RNR_STOCK_LAST &&
            !rnr_install_course(rnr_extra_course(mods->circuit), ram)) return;
#endif
        unsigned id = ram[0x13bf];
        if (mods->assets && id < sizeof mods->assets->laps && mods->assets->laps[id])
            ram[0x1f40] = mods->assets->laps[id];
        return;
    }
    if (m->cpu.pc != 0x80b3u && m->cpu.pc != 0xa01du) {
        if (m->cpu.pc == 0x80a2u) {
#if defined(_WIN32) && !defined(RNR_LIBRARY)
            /* Use the easier grid for the first pass, then restore the
               final division before any review or travel decisions. */
            if (single_world(ram) && rnr_roster_career(ram) && ram[0x299] < 6 && m->rom)
                ram[0x29a] = ram[0x29b] < RNR_BYTE(m->rom,0x29eu + ram[0x299],RNR_DIRECT)/2;
#endif
#ifdef RNR_LIBRARY
            mods->series_busy = (uint8_t)rnr_roster_career(ram);
#endif
            memset(mods->pickup, 0, sizeof(mods->pickup));
            mods->jet_active = 0;
            if (two_player_career(ram)) ++mods->race_requests;
#if defined(_WIN32) && !defined(RNR_LIBRARY)
        } else if (m->cpu.pc == 0x80c4u) {
            if (single_world(ram) && rnr_roster_career(ram)) ram[0x29a] = 0;
#endif
#ifdef RNR_LIBRARY
        } else if (m->cpu.pc == 0x80c4u && mods->series_busy) {
            /* Settlement completed, just before the stock division counter
               advances. $029B can reset before all twelve rounds are over. */
            if (mods->circuit == RNR_SERIES_MODE && rnr_series_race(0))
                mods->series_round = (uint8_t)rnr_series_index(mods->series_round + 1u);
            mods->series_busy = 0;
#endif
        } else if (m->cpu.pc == 0x8a51u || m->cpu.pc == 0x8a82u) {
            rnr_roster_grid(mods, m);
            if (m->cpu.pc == 0x8a51u) init_profile(mods, m);
        } else if (m->cpu.pc == 0xdfc7u) {
            add_bonus(mods, m);
        } else {
            driver_step(mods, m);
        }
        return;
    }
    if (!players || players > 2u || ram[0x0255] || ram[0x031c]) return;

    if (m->cpu.pc == 0x80b3u && mods->circuit && mods->circuit <= 4) {
        /* The normal $80:80A2 path has just selected the next course. Read
           the same planet-relative tables but leave career progress alone. */
        unsigned planet = ram[0x0299];
        unsigned index;
        uint8_t course;
        if (planet >= 6u || !m->rom || m->rom_size != JSV10_2_ROM_SIZE) return;
        index = RNR_BYTE(m->rom, 0x02a4u + planet, RNR_DIRECT) + mods->circuit - 1u;
        if (index >= 72u) return;
        course = RNR_BYTE(m->rom, 0x02aau + index, RNR_DIRECT);
        if (course >= 1u && course <= 36u) ram[0x13bf] = course;
    } else if (m->cpu.pc == 0xa01du && mods->speed_percent) {
        /* $80:A01A just stored the per-update limit in $0BD4. Use its
           original accumulator value so an interrupted RTS cannot compound
           the adjustment. Boost and other later game effects remain live. */
        unsigned car = m->cpu.x;
        unsigned limit = m->cpu.a & 0xffu;
        unsigned adjusted;
        int extra = car >= 2 && car < mods->driving && rnr_mods_race_active(mods, m);
        if ((!extra && (car >= players || ram[0x0e25u + car])) ||
            ram[0x0bd4] != limit || !limit || limit > 48u)
            return;
        adjusted = (limit * mods->speed_percent + 50u) / 100u;
        ram[0x0bd4] = (uint8_t)(adjusted > 48u ? 48u : adjusted);
    }
}
