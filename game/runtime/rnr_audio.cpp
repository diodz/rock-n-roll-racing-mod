#include "rnr_audio.h"
#include "v10_2_audio/sc_static_apu.h"
#include <cstring>

// Only the family simulation worker wraps frames. A changed pad can leave
// the complete sound bus unchanged. Reuse that work only on byte-identical
// entry state AND a matching stream of clock, operation, port and write data.
// The machine observes only read results and the last sync clock mid-frame.
namespace {
enum Kind : uint8_t { Sync, Bus, Read, Write };
struct Event {
    uint32_t delta;
    Kind kind;
    uint8_t port, value;
};
struct State {
    JSV10_2Apu status;
    uint8_t core[120 * 1024];
};
struct Frame {
    State before, after;
    Event events[4096];
    int16_t pcm[640][2];
    unsigned count, samples;
    bool valid;
};
// Bounded, worker-private scratch. A longer rewind, busy upload, oversized
// snapshot or overflowing log always takes the ordinary emulation path.
constexpr unsigned window = 8;
Frame history[window];
State scratch;
Frame *recording, *candidate;
unsigned cursor;

bool capture(State &state, const JSV10_2Apu *apu) {
    std::memcpy(&state.status, apu, sizeof(*apu));
    return sc_static_apu_rollback_save(state.core, sizeof(state.core));
}

JSV10_2ApuResult run(JSV10_2Apu *apu, Kind kind, uint64_t clock, uint8_t port, uint8_t *value) {
    switch (kind) {
        case Bus: return js_v10_2_apu_sync_bus(apu, clock);
        case Sync: return js_v10_2_apu_sync(apu, clock);
        case Read: return js_v10_2_apu_cpu_read(apu, port, value);
        case Write: return js_v10_2_apu_cpu_write(apu, port, *value);
    }
    return JSV10_2_APU_PROTOCOL_ERROR;
}

// The live SMP and DSP have stayed at frame entry. Execute the prefix once
// before the first differing access, including all of its audio output.
JSV10_2ApuResult catch_up(JSV10_2Apu *apu) {
    const Frame &frame = *candidate;
    candidate = nullptr;
    std::memcpy(apu, &frame.before.status, sizeof(*apu));
    for (unsigned i = 0; i < cursor; ++i) {
        const Event &e = frame.events[i];
        uint8_t value = e.value;
        auto result = run(apu, e.kind, frame.before.status.last_master_clock + e.delta, e.port, &value);
        if (result != JSV10_2_APU_OK) return result;
        if (value != e.value) return JSV10_2_APU_PROTOCOL_ERROR;
    }
    return JSV10_2_APU_OK;
}

JSV10_2ApuResult access(JSV10_2Apu *apu, Kind kind, uint64_t clock, uint8_t port, uint8_t *value) {
    if (candidate) {
        if (cursor < candidate->count) {
            const Event &e = candidate->events[cursor];
            if (e.kind == kind && e.port == port && (kind != Write || e.value == *value) &&
                e.delta == clock - candidate->before.status.last_master_clock) {
                ++cursor;
                if (kind == Read) *value = e.value;
                apu->last_master_clock = clock;
                return JSV10_2_APU_OK;
            }
        }
        auto result = catch_up(apu);
        if (result != JSV10_2_APU_OK) return result;
    }
    auto result = run(apu, kind, clock, port, value);
    if (recording) {
        uint64_t delta = clock - recording->before.status.last_master_clock;
        if (result != JSV10_2_APU_OK || delta > UINT32_MAX ||
            recording->count == sizeof(recording->events) / sizeof(Event)) recording = nullptr;
        else recording->events[recording->count++] = {
            (uint32_t)delta, kind, port, (uint8_t)(value ? *value : 0)
        };
    }
    return result;
}
}

void rnr_audio_reset(void) {
    recording = candidate = nullptr;
    for (auto &frame : history) frame.valid = false;
}

void rnr_audio_begin(JSV10_2Apu *apu, uint64_t sequence, int replay) {
    Frame &frame = history[sequence % window];
    recording = candidate = nullptr;
    if (!replay) {
        frame.valid = false;
        frame.count = frame.samples = 0;
        if (capture(frame.before, apu)) recording = &frame;
    } else if (frame.valid && !std::memcmp(&frame.before.status, apu, sizeof(*apu)) &&
               capture(scratch, apu) &&
               !std::memcmp(frame.before.core, scratch.core, sc_static_apu_snapshot_size())) {
        candidate = &frame;
        cursor = 0;
    }
}

void rnr_audio_sample(int16_t left, int16_t right) {
    if (!recording) return;
    if (recording->samples == sizeof(recording->pcm) / sizeof(recording->pcm[0])) {
        recording = nullptr;
        return;
    }
    auto &sample = recording->pcm[recording->samples++];
    sample[0] = left;
    sample[1] = right;
}

int rnr_audio_end(JSV10_2Apu *apu, JSV10_2AudioSink sink, void *context) {
    if (recording) {
        recording->valid = capture(recording->after, apu);
        recording = nullptr;
    }
    if (!candidate) return 1;
    const Frame &frame = *candidate;
    if (cursor != frame.count ||
        !sc_static_apu_rollback_load(frame.after.core, sc_static_apu_snapshot_size(), apu->last_master_clock))
        return catch_up(apu) == JSV10_2_APU_OK;
    candidate = nullptr;
    std::memcpy(apu, &frame.after.status, sizeof(*apu));
    for (unsigned i = 0; i < frame.samples; ++i)
        sink(context, frame.pcm[i][0], frame.pcm[i][1]);
    return 1;
}

JSV10_2ApuResult rnr_audio_sync(JSV10_2Apu *apu, uint64_t clock) {
    return access(apu, Sync, clock, 0, nullptr);
}
JSV10_2ApuResult rnr_audio_bus(JSV10_2Apu *apu, uint64_t clock) {
    return access(apu, Bus, clock, 0, nullptr);
}
JSV10_2ApuResult rnr_audio_read(JSV10_2Apu *apu, uint8_t port, uint8_t *value) {
    return access(apu, Read, apu->last_master_clock, port, value);
}
JSV10_2ApuResult rnr_audio_write(JSV10_2Apu *apu, uint8_t port, uint8_t value) {
    return access(apu, Write, apu->last_master_clock, port, &value);
}
