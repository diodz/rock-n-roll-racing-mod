#include "rnr_opening.h"
#include "rnr_flow.h"
#include "rnr_race_host.h"
#include "rnr_session.h"
#include <emscripten/emscripten.h>
#include <string.h>

enum { CONFIRM=0xd0c0, UP=0x800, DOWN=0x400, QUIET=1, MOVE, ACCEPT };
static int enabled;
static RnrOpening menu;
_Static_assert(sizeof(RnrOpening) == 8 && sizeof(RnrOpening) <= sizeof(RnrRunning),
               "Opening must fit the shared checkpoint trailer");

EMSCRIPTEN_KEEPALIVE int rnr_native_opening(int value) {
    /* Restores choose their own path. Only acquire a fresh, neutral title
       after the snapshot common to old and new careers has been taken. */
    return enabled = value && rnr_race_slots();
}
EMSCRIPTEN_KEEPALIVE int rnr_opening_active(void) { return menu.page; }
const RnrOpening *rnr_opening(void) { return menu.page ? &menu : NULL; }
void rnr_opening_restore(const RnrOpening *saved) {
    if (saved) menu = *saved;
    else memset(&menu,0,sizeof menu);
}
void rnr_opening_latch(uint16_t held) { menu.held &= held; }

/* The compatibility entry to the next scene returns through the outer
   title call. Validate the saved wait loop before using that return. */
static int parked(const JSCPU *cpu, const uint8_t *r) {
    if (rnr_flow_active(r)) return 1;
    return !cpu->e && cpu->pbr == 0x81 && cpu->dbr == 0x81 &&
           (cpu->pc == 0xf614 || cpu->pc == 0xf617) && cpu->s == 0x1f7 &&
           r[0x1fa] == 0x45 && r[0x1fb] == 0xac;
}

int rnr_opening_valid(const RnrOpening *v, const JSCPU *cpu, const uint8_t *r) {
    if (!parked(cpu,r) || v->page < OPEN_TITLE || v->page > OPEN_LEVEL ||
        v->leaving > 1 || v->reserved[0] || v->reserved[1] || v->reserved[2] ||
        (v->held & ~(UP|DOWN|CONFIRM)) || r[0x13b6] > 30 || r[0x336] > 2 ||
        r[0x31b] + r[0x31c] > 1 || r[0xbff] > 2 ||
        r[0x13b8] > (v->page == OPEN_COUNT ? 1 : 2)) return 0;
    if ((r[0x31b] || r[0x31c]) && (r[0xbff] > rnr_session_player_limit() ||
        (v->page == OPEN_COUNT && r[0x13b8] >= rnr_session_player_limit()))) return 0;
    if (v->leaving) {
        if (v->delay || r[0x355] || r[0x35f] >= 15 || r[0xf0e] > 1) return 0;
    } else if (r[0x355] != 12 || r[0x35f] != 15 || r[0xf0e] != 1 ||
               v->delay > (v->page == OPEN_TITLE ? 32 : 1)) return 0;
    if (v->page <= OPEN_MAIN) return !r[0xbff] && !r[0x31b] && !r[0x31c];
    if (v->page == OPEN_LEVEL) return r[0xbff] && (r[0x31b] || r[0x31c]);
    return !r[0xbff] || (v->leaving ? !r[0x31b] && !r[0x31c] : v->delay);
}

static void show(uint8_t *r, unsigned page) {
    menu.page = page;
    r[0x13b8] = 0;
    r[0x13b6] = 1;
    r[0x14fe] = page == OPEN_COUNT ? 0 : 0x50;
    r[0x1501] = r[0x1502] = page == OPEN_COUNT ? 0x55 : 0;
    r[0x2c0] = 0x84; /* fifteen seconds */
    r[0x2c1] = 3;
}

static void finish(uint8_t *r, int timeout) {
    menu.leaving = 1;
    menu.delay = 0;
    r[0xf0e] = timeout;
    r[0x355] = 0;
    r[0x35f] = 14;
    r[0x240] = 0;
    memset(r+0x33d,0,4);
}

static void confirm(uint8_t *r) {
    unsigned cursor = r[0x13b8];
    switch (menu.page) {
    case OPEN_TITLE:
        show(r,OPEN_MAIN);
        break;
    case OPEN_MAIN:
        r[0x31b] = cursor == 0;
        r[0x31c] = cursor == 2;
        if (r[0x31c]) {
            /* Both Versus profiles start with a fully stocked garage. */
            for (unsigned i=0xdf6; i<=0xe02; i+=4) r[i] = r[i+1] = 3;
            for (unsigned i=0xe6f; i<=0xe8b; i+=4) r[i] = r[i+1] = 7;
        }
        show(r,OPEN_COUNT);
        break;
    case OPEN_COUNT:
        if (r[0xbff]) show(r,OPEN_LEVEL);
        else {
            r[0xbff] = cursor+1;
            if (r[0x31b] || r[0x31c]) menu.delay = 1;
            else finish(r,0); /* password */
        }
        break;
    case OPEN_LEVEL:
        r[0x336] = cursor;
        finish(r,0);
        break;
    }
}

/* Return zero for the compatibility handoff or one plus the sound ID.
   Direct benchmark ports use the two-row count. The session handles the
   four-row career choice and routes its accepted setup through port one. */
int rnr_opening_input(JSV10_2Machine *m, uint16_t *a, uint16_t *b) {
    uint8_t *r = m->wram;
    if (!menu.page) {
        if ((!rnr_flow_active(r) && (!enabled || m->frame_sequence != 1045)) || r[0x355] != 12 || r[0x330] ||
            !parked(&m->cpu,r)) return 0;
        menu = (RnrOpening){.page=OPEN_TITLE};
    }
    if (menu.leaving) {
        if (r[0x35f]) {
            --r[0x35f];
            return QUIET;
        }
        /* Drop the inner title wait and resume at the common exit.
           The compatibility loader still owns the video register reset. */
        m->cpu.s += 2;
        m->cpu.pc = 0xf512;
        *a = *b = 0;
        return 0;
    }
    unsigned pressed = *a & ~menu.held;
    menu.held = *a & (CONFIRM|UP|DOWN);
    if (menu.delay) {
        if (!--menu.delay) confirm(r);
        return QUIET;
    }
    unsigned remaining = r[0x2c0] | r[0x2c1]<<8;
    if (remaining) --remaining;
    r[0x2c0] = (uint8_t)remaining;
    r[0x2c1] = remaining>>8;
    if (!remaining) {
        finish(r,1);
        return QUIET;
    }
    if (pressed & CONFIRM) {
        menu.delay = menu.page == OPEN_TITLE ? 32 : 1;
        r[0x296] = 0;
        return ACCEPT;
    }
    if (menu.page == OPEN_TITLE) return QUIET;
    unsigned rows = menu.page == OPEN_COUNT ? 2 : 3;
    if (menu.page == OPEN_COUNT && rnr_session_count_rows() == 1) rows = 1;
    if (pressed & (UP|DOWN))
        r[0x13b8] = (r[0x13b8] + (pressed & UP ? rows-1 : 1)) % rows;
    if ((pressed & (UP|DOWN)) || r[0x296]) {
        r[0x13b6] = 1;
        r[0x296] = 0;
        return MOVE;
    }
    r[0x13b6] = r[0x13b6]%30 + 1;
    return QUIET;
}

void rnr_opening_step(JSV10_2Machine *m) {
    /* The screen already faded in Wasm. Use the existing forced blank
       and return to the password, driver or demo loader exactly once. */
    if (menu.leaving && !m->wram[0x35f] && !m->cpu.e &&
        !m->scheduler.nmi_pending && !m->scheduler.nmi_signal &&
        !(m->scheduler.irq_source && !(m->cpu.p & JS_P_I))) {
        m->cpu.pc = 0xa40f;
        rnr_opening_restore(NULL);
    }
}
