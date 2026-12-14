#include "rnr_dispatch.h"
#include <stdio.h>
#include <stdlib.h>

/* Compile one real shard with the browser hook alongside the native reference. */
#define js_v10_2_compact_execute rnr_dispatch_record
#define js_v10_2_compact_group_2020 test_lookup
#include "js_v10_2_compact_group_2020.c"
#undef js_v10_2_compact_group_2020
#undef js_v10_2_compact_execute

#define CHECK(condition) do { if (!(condition)) { \
    fprintf(stderr, "dispatch line %d: %s\n", __LINE__, #condition); exit(EXIT_FAILURE); \
} } while (0)

int main(void) {
    /* CLC at $80:800C, with both index and accumulator in 8-bit mode. */
    JSCPU cpu = {0};
    JSStop stop = {0};
    cpu.pbr = 0x80;
    cpu.pc = 0x800c;
    cpu.p = JS_P_C | JS_P_X | JS_P_M;
    uint32_t key = js_cpu_context_key(&cpu);
    RnrDispatch *slot = rnr_dispatch_slot(key);
    CHECK(rnr_instruction_plan(key) == js_v10_2_timing_plan(key));
    CHECK(!slot->parameters);
    CHECK(test_lookup(&cpu, NULL, &stop, key) == JS_EXEC_OK);
    CHECK(slot->parameters && slot->plan->key == key);
    CHECK(cpu.pc == 0x800d && !(cpu.p & JS_P_C));

    cpu.pc = 0x800c;
    cpu.p |= JS_P_C | JS_P_N;
    CHECK(rnr_instruction_step(key, &cpu, NULL, &stop) == JS_EXEC_OK);
    CHECK(cpu.pc == 0x800d && cpu.p == (JS_P_X | JS_P_M | JS_P_N));

    /* High index bits aren't part of the key. A hit must still reject them. */
    cpu.pc = 0x800c;
    cpu.y = 0x100;
    CHECK(js_cpu_context_key(&cpu) == key);
    CHECK(rnr_instruction_step(key, &cpu, NULL, &stop) == JS_EXEC_STOP);
    CHECK(stop.reason == JS_STOP_INVALID_CPU_STATE);

    /* Same slot, unknown context in the low half of the bank. */
    uint32_t missing = key ^ (0x8000u << 3);
    CHECK(rnr_dispatch_slot(missing) == slot);
    CHECK(!rnr_instruction_plan(missing));
    CHECK(!slot->parameters && !slot->plan);
    CHECK(rnr_instruction_plan(key) && !slot->parameters);
    return 0;
}
