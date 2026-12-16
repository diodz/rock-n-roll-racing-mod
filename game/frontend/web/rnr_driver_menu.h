#ifndef RNR_DRIVER_MENU_H
#define RNR_DRIVER_MENU_H
#include "rnr_mods.h"

/* Lives in the same full checkpoint trailer as a running race. The
   departing card stays visible while the next screen takes ownership. */
typedef struct RnrDriverMenu {
    uint32_t ticks;
    uint16_t held;
    uint8_t player, hero;
    uint8_t state, slide, reserved[2];
} RnrDriverMenu;

int rnr_native_menu(int enabled);
int rnr_menu_active(void);
const RnrDriverMenu *rnr_driver_menu(void);
void rnr_driver_reset(void);
int rnr_driver_left(void);
void rnr_driver_latch(const uint16_t held[4]);
void rnr_driver_restore(const RnrDriverMenu *saved);
int rnr_driver_valid(const RnrDriverMenu *saved, const uint8_t *ram,
                       const RnrMenus *menus, unsigned count);
int rnr_driver_entering(const uint8_t *ram);
void rnr_driver_transition(const JSV10_2Machine *m, const RnrMods *mods,
                           int entering, uint16_t a, uint16_t b);
enum { DRIVER_BRIDGE, DRIVER_IDLE, DRIVER_MOVED };
int rnr_driver_input(JSV10_2Machine *m, const RnrMods *mods, uint16_t *a, uint16_t *b);
int rnr_menu_command(JSV10_2Machine *m, unsigned sound, unsigned command);
int rnr_menu_tick(JSV10_2Machine *m, unsigned sound);
int rnr_driver_advance(JSV10_2Machine *m, int action);

#endif
