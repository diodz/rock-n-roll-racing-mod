/* Native grid construction. Career progress and the editor's chosen
   terrain are independent. Only the latter changes the grip modifiers. */
#include "rnr_grid12.h"
#include "rnr_flow.h"
#include "rnr_prizes.h"
#include "rnr_results.h"
#include "rnr_inventory.h"
#include "rnr_fleet.h"
#include "rnr_gameplay.h"
#include "rnr_map12.h"
#include "rnr_race_host.h"
#include "rnr_resource.h"
#include "rnr_roster.h"
#include "rnr_sprite12.h"
#include <string.h>

static const uint16_t stat[] = {0xee5,0xee9,0xed7,0xedb,0xeed};

/* Each layout is visited twice. Keep the opening opponents for the first
   pass and bring in their stronger cars for the return leg. */
static unsigned rival_tier(const uint8_t *r) {
    if (!rnr_flow_single(r)) return r[0x29a];
    return r[0x29b] < rnr_results_length(r[0x299])/2;
}

static int human(JSV10_2Machine *m, const RnrMods *mods, unsigned i, unsigned planet) {
    static const uint16_t level[] = {0xdf6,0xdf6,0xdfa,0xdfa,0xe02};
    static const uint16_t ability[] = {0xee5,0xee9,0xeed,0xedb};
    const uint8_t *store = m->rom;
    uint8_t *r = m->wram;
    unsigned model = r[0xdf2+i], hero = r[0x29c+i];
    if (!rnr_model_valid(model) || hero >= rnr_roster_size(mods)) return 0;
    r[0xe2d+i] = r[0x2a2+i];
    r[0x20c+i] = rnr_voice(m,hero);
    for (unsigned j=0; j<5; ++j) {
        unsigned n = r[level[j]+i];
        if (n > 3) return 0;
        r[stat[j]+i] = RNR_BUS_DATA(store,0x966f8+5*j+rnr_chassis(model)) +
                       RNR_BUS_DATA(store,0x96711+4*j+n);
    }
    if (model == RNR_HATCH) {
        /* Short wheelbase. Trade two speed points for pickup and turn-in.
           Leave headroom for the largest driver acceleration bonus. */
        r[0xee5+i] -= 2;
        r[0xee9+i] = r[0xee9+i] > 223 ? 231 : r[0xee9+i]+8;
        ++r[0xedb+i];
    }
    rnr_fleet_grid(mods,r,i);
    r[0xed7+i] += RNR_BUS_DATA(store,0x96725+planet);
    r[0xedb+i] += RNR_BUS_DATA(store,0x9672b+planet);

    const uint8_t *bonus = NULL;
    if (hero >= RNR_ROSTER) {
        const uint8_t *custom = mods->assets->custom[hero-RNR_ROSTER];
        if (!custom) return 0;
        bonus = custom+26;
    } else if (!r[0x31c] && mods->assets && mods->assets->gameplay) {
        bonus = mods->assets->gameplay+RNR_GAMEPLAY_HEROES+4*hero;
    }
    for (unsigned j=0; j<4; ++j)
        r[ability[j]+i] += bonus ? bonus[j] : RNR_BUS_DATA(store,0xabed+7*j+rnr_ability(hero));
    if (model >= 2 && rnr_wheel_skills_active(r)) {
        unsigned seat = !i && r[0x33b] ? 1 : i;
        unsigned engine = rnr_advanced_level(r,seat,0), tires = rnr_advanced_level(r,seat,2);
        /* Racing Engine adds two speed points, Supercharger one more. */
        if (engine) r[0xee5+i] += engine+1;
        unsigned power = r[0xee9+i]+12*engine, grip = r[0xed7+i]+7*tires;
        r[0xee9+i] = power > 255 ? 255 : power;
        r[0xed7+i] = grip > 255 ? 255 : grip;
        r[0xedb+i] += tires;
    }
    if (r[0xee5+i] > 48) r[0xee5+i] = 48;
    return 1;
}

/* The six columns in each row are indexed by career planet. Each CPU
   stat starts with the weaker of the first two players' corresponding
   stats. The multiplayer caps are skipped in Versus. */
static int rival(const uint8_t *store, uint8_t *r, const RnrMods *mods, unsigned i) {
    unsigned mode = r[0x336], planet = r[0x299];
    if (!r[0x31c] && mods->assets && mods->assets->gameplay && mods->assets->gameplay[127])
        mode = mods->assets->gameplay[127]-1;
    if (mode >= 3) return 0;
    unsigned pair = r[0xbff] == 2;
    unsigned index = 6*pair+2*mode+rival_tier(r);
    unsigned offset = 0x88000+rnr_resource_word(RNR_TABLE(store,0x96731+2*index));
    if (offset < 0x96749 || offset > 0x96d31-126) return 0;
    for (unsigned j=0; j<7; ++j) {
        unsigned p = j && j < 6 ? stat[j-1] : 0xdfe;
        int value = j == 6 ? 0 : pair && r[p+1] < r[p] ? r[p+1] : r[p];
        unsigned row = offset+18*j+planet;
        int min = RNR_BUS_DATA(store,row), max = RNR_BUS_DATA(store,row+6);
        if (value < min) value = min;
        if (!r[0x31c] && value > max) value = max;
        value += (int8_t)RNR_BUS_DATA(store,row+12);
        if (j == 6) {
            for (unsigned type=0; type<8; ++type) r[0xe6f+4*type+i] = (uint8_t)value;
        } else r[p+i] = (uint8_t)value;
    }
    return 1;
}

static int opponent(JSV10_2Machine *m, const RnrMods *mods, unsigned i,
                    unsigned rank, unsigned demo) {
    const uint8_t *store = m->rom;
    uint8_t *r = m->wram;
    unsigned planet = r[0x299];
    unsigned model = RNR_BUS_DATA(store,0x2181+8*planet+4*rival_tier(r)+rank);
    if (model >= 5 || r[0xe31] >= 8) return 0;
    r[0xdf2+i] = model;
    /* A solo continuation can leave a custom driver in the vacated
       second slot. Only the human setup branch installs abilities. */
    if (r[0x29c+i] >= RNR_ROSTER) r[0x29c+i] = 0;
    /* Some player paints overlap the opponent pool. Only change a
       conflicting rival, keeping all other stock assignments intact. */
    unsigned paint = RNR_BUS_DATA(store,0x2168+r[0xe31]++);
    if (!demo && memchr(r+0xe2d,paint,i)) {
        static const uint8_t alternatives[] = {6,5,3,2,4,0};
        for (unsigned j=0; j<sizeof alternatives; ++j)
            if (!memchr(r+0xe2d,alternatives[j],i)) { paint = alternatives[j]; break; }
    }
    /* The indexed sprites and HD masks read separate paint fields. */
    r[0x2a2+i] = r[0xe2d+i] = paint;
    ++r[0xe32];
    for (unsigned j=0; j<3; ++j) {
        unsigned id = RNR_BUS_DATA(store,0x21b1+5*j+model);
        unsigned type = rnr_model_gear(model,j,rnr_equip_decode(j,id));
        r[0xe33+4*j+i] = demo ? id : rnr_equip_encode(j,type);
    }
    if (demo) {
        static const uint8_t preset[] = {44,240,208,8,48};
        unsigned id = i < 2 ? (i ? RNR_HEROES+planet : 0) : RNR_RIP+i-2;
        r[0x20c+i] = rnr_voice(m,id);
        r[0xdfe + i] = 3;
        for (unsigned j=0; j<5; ++j) r[stat[j]+i] = preset[j];
        for (unsigned j=0; j<8; ++j) r[0xe6f+4*j+i] = i < 2;
        return 1;
    }
    unsigned role = rank ? RNR_RIP+rank-1 : RNR_HEROES+planet;
    r[0x20c+i] = rnr_voice(m,rnr_roster_rival(mods,r,role));
    return rival(store,r,mods,i);
}

static int drivers(JSV10_2Machine *m, const RnrMods *mods, unsigned planet, unsigned demo) {
    uint8_t *r = m->wram;
    unsigned rank = 0;
    r[0xe31] = demo ? 0 : 4;
    r[0xe32] = 0;
    memset(r+0xe91,0,32);
    for (unsigned i=0; i<4; ++i) {
        r[0xe25+i] = i >= r[0xbff];
        int player = !demo && (i < r[0xbff] || rnr_mods_grid_profile(mods,m,i));
        if (player) {
            if (i < r[0xbff]) r[0xdf2+i] = r[0x2a0+i];
            if (!human(m,mods,i,planet)) return 0;
            /* A solo continuation moves P2's car to grid slot zero. */
            unsigned nitro = rnr_wheel_nitro(r,!i && r[0x33b] ? 1 : i);
            if (nitro) rnr_prize_grid_nitro(r,i,nitro-1);
        } else if (!opponent(m,mods,i,rank++,demo)) return 0;
        unsigned armor = r[0xdfe + i];
        if (armor > 3) return 0;
        unsigned hp = player ? rnr_fleet_hp(rnr_fleet_seat(r,i),armor) : 0;
        if (!hp && !demo) hp = rnr_model_hp(r[0xdf2+i],armor);
        r[0xedf+i] = hp ? hp : RNR_BUS_DATA(m->rom,0x213a+armor);
        r[0xef9+i] = 5;
        r[0xef1+i] = r[0x1f40];
        r[0xefd+i] = 8;
        r[0xc39+i] = r[0xc41+i] = 0;
        for (unsigned j=0; j<3; ++j) {
            unsigned type = rnr_equip_decode(j,r[0xe33+4*j+i]);
            if (type >= RNR_EQUIPMENT_COUNT) return 0;
            unsigned slot = 4*rnr_stock_index(r,i,type)+i;
            /* A computer keeps its difficulty allowance up to the same
               model limit. Never inherit a Fleet from an empty seat. */
            if (!player && !demo) {
                unsigned limit = rnr_model_capacity(r[0xdf2+i],j);
                if (r[0xe6f+slot] > limit) r[0xe6f+slot] = limit;
            }
            /* Extra seats already applied double capacity when unpacking
               the profile. The first two cars still use the shop units. */
            r[0xe91+slot] = r[0xe6f+slot]*(type == 2 && i < 2 ? 2 : 1);
        }
    }
    return 1;
}

int rnr_grid12(JSV10_2Machine *m, RnrMods *mods, const uint8_t profiles[4],
               unsigned vs, unsigned demo) {
    if (!m || !mods || !profiles || !m->rom || m->rom_size != JSV10_2_ROM_SIZE || (vs && demo))
        return 0;
    uint8_t *r = m->wram;
    const uint8_t *store = m->rom;
    if (demo) {
        r[0x299] = r[0x29a] = r[0xbff] = 1;
        r[0x29b] = r[0x336] = r[0x33b] = r[0x31b] = 0;
    }
    r[0x31c] = !!vs;
    r[0x255] = 0;
    r[0xf0e] = demo ? 3 : 0;
    /* The lap refill cue samples the low bits of the running frame counter. */
    r[0x127e] = (uint8_t)m->frame_sequence;
    unsigned planet = r[0x299], seats = r[0xbff], track = r[0x13bf], laps = 0;
    if (planet >= RNR_PLANETS || r[0x29a] > 1 || r[0x336] >= 3 ||
        seats < 1 || seats > 2 || mods->seats > 4) return 0;
    mods->series_busy = !demo && !vs;
    if (demo) {
        track = 1;
        laps = 1;
    } else if (!vs) {
        if (seats == 2 && mods->seats > 2) seats = mods->seats;
        unsigned circuit = mods->circuit;
        if (circuit == RNR_SERIES_MODE) {
            const RnrRound *round = rnr_series_race(mods->series_round);
            if (!round) return 0;
            track = round->track;
            laps = round->laps;
            planet = rnr_series_planet(round->world,planet);
        } else if (circuit > RNR_STOCK_LAST) {
            track = circuit;
        } else {
            unsigned race = circuit ? circuit-1 : r[0x29b];
            if (race >= RNR_BUS_DATA(store,0x29e + planet)) return 0;
            track = RNR_BUS_DATA(store,0x2aa+RNR_BUS_DATA(store,0x2a4+planet)+race);
        }
    }
    r[0x13bf] = track;
    r[0x1f41] = 4;
    r[0x328] = 1;
    r[0x355] = 2;
    r[0x356] = r[0xbff] == 2 ? 2 : 0;
    r[0x35f] = 15;
    r[0xbef] = 48;
    r[0xbeb] = r[0xbfe] = r[0xe1c] = r[0xe1d] = 0;
    r[0xbed] = r[0xbee] = r[0xb8e] = 0;
    mods->jet_active = 0;
    memset(mods->pickup,0,sizeof mods->pickup);
    if (!rnr_map12(m,mods,planet,track,laps) || !drivers(m,mods,planet,demo)) return 0;
    if (!demo) rnr_map12_start(r,seats);
    return rnr_sprite12(m,demo ? 0 : seats) && rnr_race_open(m,mods,profiles,seats);
}
