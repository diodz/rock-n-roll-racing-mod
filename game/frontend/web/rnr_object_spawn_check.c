/* Derive each timed store from the live source. A snapshot between stores
   already contains everything needed to resume, including the parent slot. */
#include "rnr_physics_check.h"
#include "rnr_object_spawn.h"
#include "rnr_object_life.h"
#include "rnr_library.h"
#include <emscripten/emscripten.h>

enum { LAUNCH_HEIGHT = 300, FRACTION_X, FRACTION_Y, ORIGIN_X, ORIGIN_Y,
       VELOCITY_X, VELOCITY_Y, VELOCITY_Z, CHILD_HEIGHT, CHILD_X, CHILD_Y,
       CHILD_X_LOW, CHILD_X_HIGH, CHILD_Y_LOW, CHILD_Y_HIGH, CENTER_X, CENTER_Y };
#ifdef RNR_PHYSICS_CHECK
typedef struct {
    uint32_t launches, fractions, velocities, trails, children, impacts, expiries, writes;
} ObjectSpawnStats;
_Static_assert(sizeof(ObjectSpawnStats) == 8 * sizeof(uint32_t), "Update physics-parity.mjs");
static ObjectSpawnStats stats;
EMSCRIPTEN_KEEPALIVE const ObjectSpawnStats *rnr_physics_object_spawn(void) { return &stats; }
void rnr_object_spawn_reset(void) { stats = (ObjectSpawnStats){0}; }

#define COUNT(field) (++stats.field)
#else
#define COUNT(field) ((void)0)
#endif

static uint16_t word(const uint8_t *p) {
    return (uint16_t)(p[0] | (unsigned)p[1] << 8);
}

static uint16_t table(const JSV10_2Machine *m, unsigned address) {
    return (uint16_t)(RNR_BUS_DATA(m->rom,address) | (unsigned)RNR_BUS_DATA(m->rom,address+1) << 8);
}

static void result(JSV10_2Machine *m, unsigned slot, unsigned field, uint16_t value) {
    rnr_physics_compare(m,slot,field,value,m->cpu.a);
#ifdef RNR_PHYSICS_NATIVE
    m->cpu.a = value;
    COUNT(writes);
#endif
}

static void launch(JSV10_2Machine *m) {
    const uint8_t *r = m->wram;
    unsigned pc = m->cpu.pc, x = m->cpu.x, y = m->cpu.y, d = m->cpu.d;
    unsigned slot = word(r+0x1257)/2;
    if (slot >= RNR_OBJECT_SLOTS) return;
    switch (pc) {
    case 0x95fe: case 0xbb96: {
        unsigned car = pc == 0x95fe ? x : y/3;
        if (car >= 4) return;
        if (pc == 0x95fe) COUNT(launches);
        else COUNT(trails);
        result(m,slot,LAUNCH_HEIGHT,r[0xa45+car]+1);
        break;
    }
    case 0x9610: case 0x9618: case 0x9620: case 0x9628: case 0xbb77: case 0xbb83: {
        int trail = pc >= 0xbb77;
        int vertical = pc == 0x9618 || pc == 0x9628 || pc == 0xbb83;
        unsigned index = trail ? y : x;
        if (index >= 12) return;
        unsigned position = (vertical ? 0xee : 0xdc) + index + (trail ? 0 : d);
        uint16_t offset = word(r+(uint16_t)(d+(vertical ? 0x9e : 0x9c)));
        RnrObjectOrigin origin = rnr_object_origin(r+(uint16_t)position,offset,trail);
        if (pc == 0x9610 || pc == 0x9618) {
            COUNT(fractions);
            result(m,slot,vertical ? FRACTION_Y : FRACTION_X,origin.fraction);
        } else {
#ifdef RNR_PHYSICS_NATIVE
            if (pc == 0x9620 && rnr_physics_test_consume(TEST_OBJECT_SPAWN)) ++origin.whole;
#endif
            result(m,slot,vertical ? ORIGIN_Y : ORIGIN_X,origin.whole);
        }
        break;
    }
    case 0xbbb2: case 0xbbca: {
        int vertical = pc == 0xbbca;
        uint8_t speed = r[(uint16_t)(d+(vertical ? 0xa3 : 0xa1))];
        result(m,slot,vertical ? VELOCITY_Y : VELOCITY_X,rnr_object_trail_velocity(speed,vertical));
        break;
    }
    case 0xbbd0: result(m,slot,VELOCITY_Z,3); break;
    case 0x9403: case 0x9493: case 0x9500:
        COUNT(velocities);
        result(m,slot,VELOCITY_X,table(m,(pc == 0x9403 ? 0x17a1 : 0x1821)+x));
        break;
    case 0x9409: case 0x9499: case 0x9506:
        result(m,slot,VELOCITY_Y,table(m,(pc == 0x9409 ? 0x17e1 : 0x1861)+x));
        break;
    case 0x949f: result(m,slot,VELOCITY_Z,0); break;
    case 0x9667: result(m,slot,VELOCITY_Z,table(m,0x18a1+x)); break;
    }
}

void rnr_object_spawn_before_step(JSV10_2Machine *m) {
    if (m->cpu.p & (JS_P_M | JS_P_X)) return;
    if (m->cpu.pbr == 0x80) {
        launch(m);
        return;
    }
    const uint8_t *r = m->wram;
    unsigned pc = m->cpu.pc, x = m->cpu.x, y = m->cpu.y;
    if (x >= 4*RNR_OBJECT_SLOTS) return;
    switch (pc) {
    case 0x8660:
        if (y >= 2*RNR_OBJECT_SLOTS || x >= 2*RNR_OBJECT_SLOTS) return;
        COUNT(children);
        result(m,x/2,CHILD_HEIGHT,word(r+0x1031+y));
        break;
    case 0x8687: case 0x868d:
        if (x >= 2*RNR_OBJECT_SLOTS) return;
        result(m,x/2,pc == 0x8687 ? CHILD_X : CHILD_Y,table(m,(pc == 0x8687 ? 0x86bd : 0x86c9)+y));
        break;
    case 0x86a0: case 0x86a6: case 0x86ac: case 0x86b2: {
        if (y >= 4*RNR_OBJECT_SLOTS) return;
        static const unsigned positions[] = {0xf71,0xf73,0xfd1,0xfd3};
        unsigned part = (pc-0x86a0)/6;
        result(m,x/4,CHILD_X_LOW+part,word(r+positions[part]+y));
        break;
    }
    case 0x87e5: case 0x87ef: case 0x8853: case 0x885d: {
        int vertical = pc == 0x87ef || pc == 0x885d;
        if (pc == 0x87e5) COUNT(impacts);
        if (pc == 0x8853) COUNT(expiries);
        uint16_t value = rnr_object_center_effect(word(r+(vertical ? 0xfd3 : 0xf73)+x),vertical);
#ifdef RNR_PHYSICS_NATIVE
        if (pc == 0x87ef && rnr_physics_test_consume(TEST_OBJECT_FRAME)) ++value;
#endif
        result(m,x/4,vertical ? CENTER_Y : CENTER_X,value);
        break;
    }
    }
}
