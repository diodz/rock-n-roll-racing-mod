#ifndef RNR_COURSE_H
#define RNR_COURSE_H

#include <string.h>
#include "v10_2_machine.h"
#include "rnr_rom_audit.h"

/* The map scanner at $92:A60C has two tile patterns. The generated JSR at
   $A643 knows only the first handler ($A251). The second ($A24C) loads 2
   instead of 0 and branches to the very same PHA at $A254. Keep the native
   call, return and map writes. No extra state is needed in saved games. */
static inline void rnr_course_before_step(JSV10_2Machine *m) {
    JSCPU *cpu = &m->cpu;
    uint8_t *r = m->wram;
    unsigned d = cpu->d;
    if (cpu->pc != 0xa643u && cpu->pc != 0xa251u) return;
    if (cpu->pbr != 0x92u || cpu->dbr != 0x92u || cpu->e ||
        (cpu->p & (JS_P_M | JS_P_X)) || cpu->x || cpu->y != 4u || cpu->a != 0xa24cu ||
        m->scheduler.cpu_stop != JSV10_2_CPU_RUNNING || m->pending_bus_stop ||
        m->scheduler.nmi_pending || m->scheduler.nmi_signal ||
        (m->scheduler.irq_source && !(cpu->p & JS_P_I))) return;

    /* The frontend checks the full US SHA-256 before starting the machine.
       The browser library includes only the descriptor. The caller and
       alternate path live in compiled code there. */
    if (!m->rom || m->rom_size != JSV10_2_ROM_SIZE ||
#ifdef RNR_LIBRARY
        memcmp(RNR_SPAN(m->rom, 0x92244u, 8, RNR_COURSE), "\x01\x00\xc8\x0a\x4c\xa2\x00\x00", 8) ||
#else
        memcmp(RNR_SPAN(m->rom, 0x92643u, 3, RNR_COURSE), "\xfc\x47\x1f", 3) ||
        memcmp(RNR_SPAN(m->rom, 0x92244u, 17, RNR_COURSE), "\x01\x00\xc8\x0a\x4c\xa2\x00\x00"
                                  "\xa9\x02\x00\x80\x03\xa9\x00\x00\x48", 17) ||
#endif
        d < 6u || d + 0x14u >= 0x2000u ||
        r[d + 0x13u] != 0x44u || r[d + 0x14u] != 0xa2u ||
        r[d - 3u] != 0x19u || r[d - 2u] != 0xa2u || r[0x1f48] != 0xa2u) return;

    if (cpu->pc == 0xa643u) {
        if (cpu->s == d - 4u && r[0x1f47] == 0x4cu) r[0x1f47] = 0x51u;
        return;
    }
    if (cpu->s == d - 6u && r[d - 5u] == 0x45u && r[d - 4u] == 0xa6u &&
        r[0x1f47] == 0x51u) {
        unsigned i;
        uint8_t byte;
        r[0x1f47] = 0x4cu;
        /* Account for the omitted LDA #$0002 and BRA +3 on the same bus
           and scheduler as the generated code, then resume at PHA. */
        for (i = 0; i < 5u; ++i)
            if (!RNR_BUS_READ(RNR_COURSE, m, 0x92a24cu + i, &byte, NULL)) return;
        js_v10_2_scheduler_internal_cycle(m);
        js_op_load_a(cpu, 2u, 16u);
        cpu->pc = 0xa254u;
    }
}

#endif
