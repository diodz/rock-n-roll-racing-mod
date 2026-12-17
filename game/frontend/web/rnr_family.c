/* Separate translation unit so that the private target's OBJECT_DEPENDS
   cannot pull a cartridge into a family build, even in a shared build tree. */
#ifndef RNR_FAMILY
#error "Build with the rnr_family target"
#endif
#include "rnr_web.c"

#ifdef RNR_NATIVE_ONLY
/* Presentation only. Never write these fields into a game or a journal. */
extern unsigned rnr_music_winner, rnr_music_grid;
EMSCRIPTEN_KEEPALIVE void rnr_music_restore(unsigned grid, unsigned winner) {
    rnr_music_grid = grid;
    rnr_music_winner = winner <= 4 ? winner : 0;
}
EMSCRIPTEN_KEEPALIVE const unsigned *rnr_music_view(void) {
    static unsigned fields[7];
    const uint8_t *r = rnr_recomp_ram(game);
    const RnrRunning *live = rnr_running();
    int active = rnr_flow_active(r) && (r[FLOW_OFFSET+4] == FLOW_CAREER || r[FLOW_OFFSET+4] == FLOW_VERSUS);
    if (!active) rnr_music_grid = rnr_music_winner = 0;
    int awards = rnr_podium() || (rnr_versus_active(r) && r[0x355] == 18);
    fields[0] = !active ? 0 : live ? 1 : awards ? 2 : r[0x355] == SHOP_GARAGE ? 3 : 4;
    fields[1] = rnr_music_grid;
    fields[2] = rnr_music_winner;
    fields[3] = live ? live->race.tick : 0;
    fields[4] = live ? live->race.paused : 0;
    fields[5] = live ? live->voice.duck : 0;
    fields[6] = r[0x334];
    return fields;
}
#endif
