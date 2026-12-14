#ifndef RNR_VOICE_H
#define RNR_VOICE_H

#include "rnr_assets.h"

/* A custom name is a normal word in the announcer queue. Use one LoROM
   mirror per name for the stream cursor. The original start address, length
   and current address in WRAM are enough to resume even halfway through a
   word on rollback. No pointers or extra playback state enter a snapshot. */
static inline void rnr_custom_voice(const RnrAssets *assets, JSV10_2Machine *m) {
    enum { FIRST_COMMAND = 40, FIRST_BANK = 0xe0 };
    uint8_t *r = m->wram;
    unsigned i, pos, width = m->cpu.p & (JS_P_M | JS_P_X);
    if (m->cpu.e || m->scheduler.nmi_pending || m->scheduler.nmi_signal ||
        (m->scheduler.irq_source && !(m->cpu.p & JS_P_I))) return;
    if (m->cpu.pc == 0xfbceu && !width) {
        /* Y = command * 3. Bypass only the directory lookup, after the
           mute check and before the first indexed cartridge read. */
        if (m->cpu.y < 3u * FIRST_COMMAND || m->cpu.y % 3u) return;
        i = m->cpu.y / 3u - FIRST_COMMAND;
        if (i >= RNR_CUSTOM_LIMIT || !assets->custom[i]) return;
        r[0x1ae9] = 0;
        r[0x1aea] = 0x80;
        r[0x1aeb] = (uint8_t)(FIRST_BANK + i);
        m->cpu.a = assets->voice_size[i] ? assets->voice_size[i] : (uint16_t)9;
        m->cpu.pc = 0xfc05u; /* STA $1AE7, then initialize $D9-DB */
    } else if (m->cpu.pc == 0xfc5bu && width == (JS_P_M | JS_P_X)) {
        /* Keep the native 88-byte transfer and handshakes. Substitute the
           byte just before STA $2141. Pad the last burst with silence and
           give an unrecorded name a single silent BRR block with END set. */
        i = (unsigned)r[0xdb] - FIRST_BANK;
        if (i >= RNR_CUSTOM_LIMIT || !assets->custom[i] || r[0xdb] != r[0x1aeb]) return;
        pos = r[0xd9] + 256u * r[0xda] - 0x8000u;
        m->cpu.a = (uint16_t)((m->cpu.a & 0xff00u) |
            (pos < assets->voice_size[i] ? assets->custom[i][RNR_CUSTOM_HEADER + pos]
                                         : (unsigned)(!pos && !assets->voice_size[i])));
    }
}

#endif
