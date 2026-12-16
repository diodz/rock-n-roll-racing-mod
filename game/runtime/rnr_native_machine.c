/* New browser games share their checkpoint layout with the compatibility
   build. Initialize its dormant fields once so the same inputs yield the
   same hashes. The sound processor is the only clocked device here. */
#include "v10_2_machine.h"
#include "rnr_audio.h"
#include "rnr_library.h"
#include <string.h>

void js_v10_2_stop_clear(JSV10_2Stop *stop) {
    if (stop) memset(stop, 0, sizeof *stop);
}

uint64_t js_v10_2_frame_sequence(const JSV10_2Machine *m) {
    return m ? m->frame_sequence : 0;
}

int js_v10_2_power_on(JSV10_2Machine *m, const uint8_t *store, size_t size,
                      const uint8_t *initial_wram) {
    if (!m || !store || size != JSV10_2_ROM_SIZE) return 0;
    memset(m, 0, sizeof *m);
    m->rom = store;
    m->rom_size = size;
    if (initial_wram) memcpy(m->wram, initial_wram, sizeof m->wram);

    m->cpu.pc = (uint16_t)(rnr_library_byte(store, 0x7ffc) |
                           (unsigned)rnr_library_byte(store, 0x7ffd) << 8);
    m->cpu.s = 0x1ff;
    m->cpu.p = JS_P_I | JS_P_M | JS_P_X;
    m->cpu.e = 1;
    m->io_port_output = m->alu.mult_operand1 = 0xff;
    m->alu.dividend = 0xffff;
    m->ppu.forced_blank = m->ppu.vram_increment = m->ppu.mosaic_size = 1;
    m->dma.active_channel = 0xff;
    for (unsigned i = 0; i < 8; ++i) {
        JSV10_2DmaChannel *c = &m->dma.channel[i];
        c->src_address = c->transfer_size = c->hdma_table_address = 0xffff;
        c->src_bank = c->dest_address = c->hdma_bank = 0xff;
        c->line_counter_repeat = c->unused_register = 0xff;
        c->invert_direction = c->decrement = c->fixed_transfer = 1;
        c->hdma_indirect = c->unused_control = 1;
        c->transfer_mode = 7;
    }

    /* Reset ends before the first DRAM refresh. The horizontal counter
       clears at clock 10 and advances once every four clocks thereafter. */
    enum { counter_reset = 10, first_refresh = 538 };
    _Static_assert(JSV10_2_RESET_STARTUP_CLOCKS >= counter_reset &&
                   JSV10_2_RESET_STARTUP_CLOCKS < first_refresh,
                   "Cold checkpoint requires a reset before the first event");
    JSV10_2Scheduler *s = &m->scheduler;
    s->owner = m;
    s->master_clock = s->hclock = JSV10_2_RESET_STARTUP_CLOCKS;
    s->hcounter = (s->hclock - counter_reset) / 4;
    s->forced_blank = s->autojoy_disabled = 1;
    s->htimer = s->vtimer = 0x1ff;
    s->autojoy_step = -1;
    s->dram_refresh_position = s->next_primary_clock = first_refresh;
    s->next_primary_event = JSV10_2_EVENT_DRAM_REFRESH;
    s->event_digest = UINT64_C(0xcbf29ce484222325);
    return js_v10_2_apu_power_on(&m->apu) &&
           rnr_audio_sync(&m->apu, s->master_clock) == JSV10_2_APU_OK;
}

void js_v10_2_shutdown(JSV10_2Machine *m) {
    if (!m) return;
    js_v10_2_apu_shutdown(&m->apu);
    memset(m, 0, sizeof *m);
}
