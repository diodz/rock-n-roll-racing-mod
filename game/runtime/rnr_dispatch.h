#ifndef RNR_DISPATCH_H
#define RNR_DISPATCH_H

#include "js_v10_2_scpu_dispatch.h"
#include "js_v10_2_timing.h"

#ifdef RNR_LIBRARY
/* Single-threaded WebAssembly instance. Entries refer exclusively to immutable
   compiler output, so checkpoint restores and new games need no invalidation. */
typedef struct {
    const JSV10_2TimingPlan *plan;
    const uint32_t *parameters;
    uint16_t template_id;
} RnrDispatch;

/* Preserve locality within a run of instructions. The bank and CPU width
   distinguish several common aliases. Only the full key can admit a hit. */
enum { RNR_DISPATCH_COUNT = 16384 };
extern RnrDispatch rnr_dispatch[RNR_DISPATCH_COUNT];
static inline RnrDispatch *rnr_dispatch_slot(uint32_t key) {
    uint32_t address = key >> 3;
    uint32_t index = address ^ ((address >> 16) * 0x9e37u) ^ ((key & 7u) << 11);
    return &rnr_dispatch[index & (RNR_DISPATCH_COUNT - 1)];
}

static inline const JSV10_2TimingPlan *rnr_instruction_plan(uint32_t key) {
    RnrDispatch *slot = rnr_dispatch_slot(key);
    if (!slot->plan || slot->plan->key != key) {
        slot->parameters = NULL;
        slot->plan = js_v10_2_timing_plan(key);
    }
    return slot->plan;
}

/* Preserve the dispatcher's CPU-state checks even on a hit. Emulation mode
   normalizes M/X in the key, and an invalid high index byte is not in it. */
static inline JSExecResult rnr_instruction_step(uint32_t key, JSCPU *cpu,
                                                const JSBus *bus, JSStop *stop) {
    const RnrDispatch *slot = rnr_dispatch_slot(key);
    if (slot->parameters && slot->plan->key == key && !cpu->e &&
        (!(cpu->p & JS_P_X) || !((cpu->x | cpu->y) & 0xff00u)))
        return js_v10_2_compact_execute(cpu, bus, stop, slot->template_id, slot->parameters);
    return js_v10_2_scpu_step(cpu, bus, stop);
}

JSExecResult rnr_dispatch_record(JSCPU *cpu, const JSBus *bus, JSStop *stop,
                                 uint16_t template_id, const uint32_t *parameters);
#else
#define rnr_instruction_plan js_v10_2_timing_plan
#define rnr_instruction_step(key, cpu, bus, stop) js_v10_2_scpu_step(cpu, bus, stop)
#endif
#endif
