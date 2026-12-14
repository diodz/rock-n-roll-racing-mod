#include "rnr_dispatch.h"

RnrDispatch rnr_dispatch[RNR_DISPATCH_COUNT];

/* Called only by generated shards after a successful exact-key lookup.
   Parameter arrays can be shared by different keys, so identify the
   instruction by the CPU state immediately before executing its body. */
JSExecResult rnr_dispatch_record(JSCPU *cpu, const JSBus *bus, JSStop *stop,
                                 uint16_t template_id, const uint32_t *parameters) {
    uint32_t key = js_cpu_context_key(cpu);
    RnrDispatch *slot = rnr_dispatch_slot(key);
    if (slot->plan && slot->plan->key == key) {
        slot->parameters = parameters;
        slot->template_id = template_id;
    }
    return js_v10_2_compact_execute(cpu, bus, stop, template_id, parameters);
}
