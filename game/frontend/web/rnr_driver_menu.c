#include "rnr_driver_menu.h"
#include "rnr_career.h"
#include "rnr_race_host.h"
#include "rnr_session.h"
#include "rnr_sound.h"
#include "rnr_roster.h"
#include <emscripten/emscripten.h>
#include <string.h>

enum { CHOOSING = 1, DEPARTING = 2, LEFT = 0x200, RIGHT = 0x100, CONFIRM = 0xd0c0 };
static RnrDriverMenu menu;
static int enabled;

EMSCRIPTEN_KEEPALIVE int rnr_native_menu(int value) {
    /* Migration toggles this between journal runs. Never change ownership
       halfway through an existing choice or resize an allocated slot. */
    return enabled = value && rnr_race_slots();
}

EMSCRIPTEN_KEEPALIVE int rnr_menu_active(void) { return menu.state == CHOOSING; }
const RnrDriverMenu *rnr_driver_menu(void) { return menu.state ? &menu : NULL; }
void rnr_driver_reset(void) { memset(&menu,0,sizeof menu); }

static int selection(const uint8_t *r) {
    return r[0x355] == 24 && r[0x356] == 4 && !r[0x2d4] && !r[0x2d5] &&
           rnr_roster_career(r);
}

static unsigned player(const uint8_t *r, const RnrMenus *u) {
    return u->turn ? u->turn : r[0x33c];
}

static uint32_t taken(const uint8_t *r, const RnrMenus *u, unsigned seat) {
    uint32_t occupied = seat ? rnr_hero_bit(r[0x29c]) : 0;
    for (unsigned i = 1; i < seat; ++i)
        occupied |= rnr_hero_bit(u->bank[i-1][0]);
    return occupied;
}

void rnr_driver_latch(const uint16_t held[4]) {
    /* A tap that ended between ticks must not disarm the next tap. */
    if (rnr_menu_active()) menu.held &= held[menu.player];
}

void rnr_driver_restore(const RnrDriverMenu *saved) {
    if (saved) menu = *saved;
    else rnr_driver_reset();
}

int rnr_driver_left(void) {
    /* A short slide moves the new home into place without locking input. */
    int distance = menu.slide & 15;
    int offset = distance * distance / 2;
    return 81 + (menu.slide & 16 ? -offset : offset);
}

int rnr_driver_valid(const RnrDriverMenu *saved, const uint8_t *r,
                       const RnrMenus *u, unsigned count) {
    if (!saved) return 1;
    if ((saved->state != CHOOSING && saved->state != DEPARTING) ||
        saved->reserved[0] || saved->reserved[1] || saved->slide > 31 ||
        saved->player > 3 || saved->player != player(r,u) ||
        saved->hero >= count || saved->player >= rnr_session_player_limit() ||
        ((taken(r,u,saved->player) | rnr_session_rules()->hidden) & rnr_hero_bit(saved->hero)) ||
        !selection(r) || (saved->state == CHOOSING && r[0x35f] != 15)) return 0;
    return 1;
}

int rnr_driver_entering(const uint8_t *r) {
    return enabled && !menu.state && r[0x35f] == 14 && selection(r);
}

void rnr_driver_transition(const JSV10_2Machine *m, const RnrMods *mods,
                           int entering, uint16_t a, uint16_t b) {
    const uint8_t *r = m->wram;
    if (menu.state == DEPARTING && !selection(r)) rnr_driver_reset();
    if (!entering || r[0x35f] != 15 || !selection(r)) return;
    unsigned seat = player(r,&mods->menus), hero = r[0x13b8];
    if (seat >= rnr_session_player_limit() || hero >= rnr_roster_size(mods)) return;
    hero = rnr_career_choice(rnr_session_rules(),taken(r,&mods->menus,seat),hero,1);
    if (hero >= rnr_roster_size(mods)) return;
    menu = (RnrDriverMenu){.player=seat,.hero=hero,.held=seat ? b : a,.state=CHOOSING};
}

int rnr_driver_input(JSV10_2Machine *m, const RnrMods *mods, uint16_t *a, uint16_t *b) {
    if (menu.state == DEPARTING) { *a = *b = 0; return 0; }
    if (!rnr_menu_active()) return 0;
    /* The session already routes the loaned P2 port to P3/P4. Keep the
       latch here so a replay or a held stick cannot repeat a selection. */
    uint16_t pad = menu.player ? *b : *a;
    unsigned edge = pad & ~menu.held;
    menu.held = pad;
    if (edge & CONFIRM) {
        /* Clear both parked port samples. The announcer and profile
           banks need one fresh confirm even if it was held at entry. */
        memset(m->wram+0x33d,0,4);
        m->wram[0x2b0] = m->wram[0x13b8] = menu.hero;
        *a = menu.player ? 0 : 0x8000;
        *b = menu.player ? 0x8000 : 0;
        menu.state = DEPARTING;
        return 0;
    }
    if (edge & (LEFT|RIGHT)) {
        unsigned count = rnr_roster_size(mods), step = edge & LEFT ? count-1 : 1;
        unsigned next = rnr_career_choice(rnr_session_rules(),taken(m->wram,&mods->menus,menu.player),
                                          menu.hero+step,edge & LEFT ? -1 : 1);
        if (next >= count || next == menu.hero) return DRIVER_IDLE;
        menu.hero = next;
        menu.slide = (edge & LEFT ? 16 : 0) | 15;
        return DRIVER_MOVED;
    }
    return DRIVER_IDLE;
}

int rnr_menu_command(JSV10_2Machine *m, unsigned sound, unsigned command) {
    return rnr_sound_tick(m,m->wram+0x1a60,sound,command);
}

int rnr_menu_tick(JSV10_2Machine *m, unsigned sound) {
    return rnr_menu_command(m,sound,2);
}

int rnr_driver_advance(JSV10_2Machine *m, int action) {
    if (menu.slide & 15) --menu.slide;
    if (menu.slide == 16) menu.slide = 0;
    ++menu.ticks;
    return rnr_menu_tick(m,action == DRIVER_MOVED);
}
