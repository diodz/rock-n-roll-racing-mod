#include "rnr_sound.h"
#include "rnr_audio.h"
#include "rnr_flow.h"
#include "rnr_resource.h"

/* The first three uploads hold the shared sound program, samples and
   effects. Only the fourth region changes when a race starts. */
int rnr_sound_install(const uint8_t *store, unsigned song, int boot) {
    if (!store || song < 3 || song > 7) return 0;
    const uint8_t *p = RNR_TABLE(store,0x10000);
    const uint8_t *end = p + (0x4eb2a - 0x10000);
    for (unsigned i=0; i<=song; ++i) {
        if (end-p < 6) return 0;
        unsigned size = rnr_resource_word(p), address = rnr_resource_word(p+2);
        unsigned entry = rnr_resource_word(p+4);
        p += 6;
        if (!size || size > (unsigned)(end-p) || (i>=3 && (entry != 0x400 || address != 0x2000 || size > 0x1800)))
            return 0;
        if ((i == song || (boot && i < 3)) &&
            !rnr_audio_install(p,address,size,boot && i == song)) return 0;
        p += size;
    }
    return 1;
}

/* The phase belongs to the current scene. In races it must roll back
   with the compact race slot, independently of the inactive menu. */
int rnr_sound_tick(JSV10_2Machine *m, uint8_t *phase, unsigned value, unsigned command) {
    if (rnr_flow_active(m->wram) && command == 2 && m->wram[0x333]) value = 0;
    if (value) {
        uint8_t ready;
        if (rnr_audio_read(&m->apu,2,&ready)) return 0;
        if (ready == *phase) {
            *phase ^= 0xc0;
            if (rnr_audio_write(&m->apu,3,(uint8_t)value) ||
                rnr_audio_write(&m->apu,2,(uint8_t)(*phase | command))) return 0;
        }
    }
    ++m->frame_sequence;
    m->scheduler.master_clock += 357366;
    return rnr_audio_sync(&m->apu,m->scheduler.master_clock) == JSV10_2_APU_OK;
}

int rnr_sound_intro(JSV10_2Machine *m, unsigned frame) {
    uint8_t *phase = m->wram+0x1a60;
    if (frame == 1 && !rnr_sound_install(m->rom,6,1)) return 0;
    if (!*phase && frame > 1) {
        uint8_t ready;
        if (rnr_audio_read(&m->apu,2,&ready)) return 0;
        if (ready == 0x80) {
            if (rnr_audio_write(&m->apu,2,ready)) return 0;
            *phase = ready;
        }
    }
    if (frame == 134) return *phase && rnr_sound_tick(m,phase,2,1);
    return rnr_sound_tick(m,phase,frame == 1014 ? 11 : frame == 1045 ? 7 : 0,2);
}
