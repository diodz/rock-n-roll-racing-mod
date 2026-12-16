/* Compare native object spans with independent single-instruction execution.
   Both paths use the compiled instruction tables and synthetic WRAM only. */
#include "v10_2_machine.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static JSV10_2Machine initial, machine, reference;
static unsigned trial, comparisons, instructions, rejections, boundaries;
static uint32_t random_state = 0x0bc7d821u;

#define CHECK(cond) do { if (!(cond)) { \
    fprintf(stderr, "object span line %d, PC %04x, trial %u: %s\n", \
            __LINE__, initial.cpu.pc, trial, #cond); exit(EXIT_FAILURE); \
} } while (0)

static unsigned random16(void) {
    random_state = random_state * 1664525u + 1013904223u;
    return random_state >> 16;
}

static uint64_t random64(void) {
    uint64_t n = 0;
    for (unsigned i = 0; i < 4; ++i) n = (n << 16) | random16();
    return n;
}

static void put(unsigned addr, unsigned value) {
    initial.wram[addr] = (uint8_t)value;
    initial.wram[addr+1] = (uint8_t)(value >> 8);
}

static void prepare(unsigned pc) {
    unsigned slot = trial % 24;
    JSCPU *c = &initial.cpu;
    c->pbr = c->dbr = 0x81;
    c->pc = (uint16_t)pc;
    c->a = (uint16_t)random16();
    c->p = (uint8_t)(random16() & ~(JS_P_M | JS_P_X | JS_P_D));
    c->x = (uint16_t)(pc == 0x8078 ? 2*slot-2 : 2*slot);
    c->y = (uint16_t)(pc == 0x8078 ? 24-slot : 4*slot);
    c->s = 0x1f0;
    put(c->s+1,0x82ae); /* Valid return for the RTS after height integration. */

    JSV10_2Scheduler *s = &initial.scheduler;
    js_v10_2_scheduler_init(s);
    s->owner = &machine;
    s->master_clock = (random64() & UINT64_C(0x7ffffffffffffffe)) | 0x10000;
    initial.apu.last_master_clock = s->master_clock - 2*(random16()%60);
    s->hclock = (uint16_t)(12 + 2*(random16()%45));
    s->hcounter = (uint16_t)(random16()%512);
    s->vcounter = s->scanline = (uint16_t)(1 + random16()%220);
    s->cpu_cycle_count = random64();
    s->event_count = random64();
    s->event_digest = random64();
    initial.open_bus = (uint8_t)random16();
    initial.wram[0x328] = 1;
    for (unsigned addr = 0xf00; addr < 0x1257; addr += 2) put(addr,random16());
    put(0x1257,c->x);
    put(0x1259,c->y);
    put(0xf11+2*slot,pc != 0x8078);
    if (pc != 0x8078 && trial < 384) {
        /* Exercise carries and signed overflow before using random words. */
        static const unsigned edge[] = {0,1,2,0x7fff,0x8000,0x8001,0xfffe,0xffff};
        unsigned speed = pc == 0x822a ? 0x1061 : pc == 0x8255 ? 0x1091 : 0x10c1;
        unsigned pos = pc == 0x822a ? 0xf72 : pc == 0x8255 ? 0xfd2 : 0x1031;
        put(speed+c->x,edge[(trial/8)%8]);
        put(pos+(pc == 0x8280 ? c->x : c->y),edge[trial%8]);
    }
}

static void step(void) {
    JSV10_2Stop stop = {0};
    CHECK(js_v10_2_step(&machine,&stop) == JS_EXEC_OK);
}

static void rejected(int batch) {
    reference = machine;
    js_v10_2_batch_bus(batch);
    CHECK(!js_v10_2_object_span(&machine));
    CHECK(!memcmp(&machine,&reference,sizeof machine));
    ++rejections;
}

static void check_boundary(unsigned clocks, unsigned steps) {
    for (unsigned i = 0; i < 3; ++i) {
        machine = initial;
        JSV10_2Scheduler *s = &machine.scheduler;
        if (i == 0) s->next_primary_clock = (uint16_t)(s->hclock+clocks);
        if (i == 1) machine.apu.last_master_clock = s->master_clock-512+clocks;
        if (i == 2) {
            s->autojoy_disabled = 0;
            s->autojoy_next_clock = s->master_clock+clocks;
        }
        /* An event on the last clock forbids batching. Moving it out by
           one scheduler quantum must leave exactly enough time. */
        rejected(1);
        if (i == 0) s->next_primary_clock += 2;
        if (i == 1) machine.apu.last_master_clock += 2;
        if (i == 2) s->autojoy_next_clock += 2;
        js_v10_2_batch_bus(1);
        CHECK(js_v10_2_object_span(&machine) == steps);
        CHECK(s->master_clock == initial.scheduler.master_clock+clocks);
        ++boundaries;
    }
}

static void compare(unsigned end) {
    machine = initial;
    js_v10_2_batch_bus(0);
    unsigned steps = 0;
    do {
        CHECK(steps < 10);
        step();
        ++steps;
    } while (machine.cpu.pc != end);
    instructions += steps;
    unsigned clocks = (unsigned)(machine.scheduler.master_clock-initial.scheduler.master_clock);
    reference = machine;
    machine = initial;
    js_v10_2_batch_bus(1);
    CHECK(js_v10_2_object_span(&machine) == steps);
    /* Compare CPU, WRAM, bus and scheduler including the event digest.
       Only the transient timing record may differ until the next step. */
    size_t dma = offsetof(JSV10_2Machine,dma);
    CHECK(!memcmp(&machine,&reference,offsetof(JSV10_2Machine,timing)));
    CHECK(!memcmp((const uint8_t *)&machine+dma,(const uint8_t *)&reference+dma,
                  sizeof machine-dma));
    machine = reference;
    js_v10_2_batch_bus(0);
    step();
    reference = machine;
    machine = initial;
    js_v10_2_batch_bus(1);
    CHECK(js_v10_2_object_span(&machine) == steps);
    step();
    CHECK(!memcmp(&machine,&reference,sizeof machine));
    ++comparisons;
    if (trial%13 == 0) check_boundary(clocks,steps);
}

static void guards(void) {
    machine = initial;
    rejected(0);
#define REJECT(change) do { machine = initial; change; rejected(1); } while (0)
    REJECT(machine.scheduler.nmi_signal = 1);
    REJECT(machine.scheduler.nmi_pending = 1);
    REJECT(machine.scheduler.irq_source = 1);
    REJECT(machine.scheduler.need_irq = 2);
    REJECT(machine.scheduler.irq_level = 1);
    REJECT(machine.scheduler.dma_pending_mask = 1);
    REJECT(machine.scheduler.dma_rendezvous_ready = JSV10_2_DMA_MANUAL);
    REJECT(machine.scheduler.cpu_stop = JSV10_2_CPU_STP);
    REJECT(machine.scheduler.hclock = 536);
    REJECT(machine.scheduler.hclock = 8);
    REJECT(machine.scheduler.hclock = 1078; machine.scheduler.next_primary_clock = 1104);
    REJECT(machine.scheduler.enable_hirq = 1;
           machine.scheduler.htimer = (machine.scheduler.hcounter+1) & 511);
    REJECT(machine.apu.last_master_clock = machine.scheduler.master_clock-510);
    REJECT(machine.pending_bus_stop = JSV10_2_STOP_APU_PROTOCOL);
    REJECT(machine.frame_ready = 1);
    REJECT(machine.memsel = 1);
    REJECT(machine.wram[0x328] = 0);
    REJECT(machine.cpu.pbr = 0x80);
    REJECT(machine.cpu.dbr = 0x7f);
    REJECT(machine.cpu.p |= JS_P_M);
    REJECT(machine.cpu.p |= JS_P_X);
    REJECT(machine.cpu.p |= JS_P_D);
    REJECT(machine.cpu.e = 1);
    REJECT(machine.cpu.pc = 0x8100);
    REJECT(++machine.cpu.x);
    REJECT(++machine.cpu.y);
    if (initial.cpu.pc == 0x8078) {
        REJECT(machine.cpu.y = 0);
        REJECT(machine.cpu.y = 25);
    } else {
        REJECT(machine.wram[0x1257] ^= 2);
        REJECT(machine.wram[0x1259] ^= 4);
        /* Matching cursors are still invalid for an unaligned or absent slot. */
        REJECT(machine.cpu.x = machine.wram[0x1257] = 1;
               machine.cpu.y = machine.wram[0x1259] = 2);
        REJECT(machine.cpu.x = machine.wram[0x1257] = 48;
               machine.cpu.y = machine.wram[0x1259] = 96);
    }
#undef REJECT
}

int main(void) {
    static const unsigned spans[][2] = {
        {0x8078,0x8078}, {0x8078,0x807f}, {0x822a,0x8253}, {0x8255,0x827e}, {0x8280,0x828f}
    };
    for (unsigned i = 0; i < sizeof spans / sizeof *spans; ++i) {
        for (trial = 0; trial < 3072; ++trial) {
            prepare(spans[i][0]);
            if (i == 1) put(0xf11+(uint16_t)(initial.cpu.x+2),random16()|1);
            compare(i == 0 && initial.cpu.y == 1 ? 0x8087 : spans[i][1]);
        }
        guards();
    }
    printf("PASS %u object spans, %u instructions, %u rejections, %u boundaries\n",
           comparisons,instructions,rejections,boundaries);
    return 0;
}
