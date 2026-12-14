#include <emscripten/emscripten.h>
#include <emscripten/heap.h>
#include <string.h>
#include "rnr_session.h"
#include "rnr_timeline.h"

/* The browser owns the allocation across room changes. Only trusted local
   addresses are used here. A peer can supply pad words, never a slot. */
unsigned rnr_render_count(void);
size_t rnr_read_audio(void);
static uint8_t *pool;
static RnrPacket incoming;
static uint32_t controls[8];
_Static_assert(sizeof(RnrPacket) == 46 * 4 && sizeof(RnrTimelineStatus) == 16 * 4 &&
               sizeof(RnrFrameInput) == 9 * 4, "Update timeline.js views");

EM_JS(void, send_packet, (const RnrPacket *p, int reliable), {
    Module['rnrTimeline'].transmit(p, !!reliable);
});
EM_JS(void, on_frame, (uint32_t tick, int replay, unsigned frames), {
    Module['rnrTimeline'].frame(tick >>> 0, !!replay, frames);
});
EM_JS(void, on_rewind, (uint32_t tick), {
    Module['rnrTimeline'].rewound(tick >>> 0);
});
EM_JS(void, on_sample, (uint32_t tick), {
    Module['rnrTimeline'].onSample(tick >>> 0);
});
EM_JS(void, on_mismatch, (uint32_t tick, uint32_t mine, uint32_t theirs, unsigned mask), {
    Module['rnrTimeline'].onMismatch(tick >>> 0, mine >>> 0, theirs >>> 0, mask);
});
EM_JS(void, on_anchor, (uint32_t tick, unsigned slot, uint32_t hash), {
    Module['rnrTimeline'].onAnchor(tick >>> 0, slot, hash >>> 0);
});

/* Archive only input-complete ticks. Encode runs at the native boundary,
   flush to storage at regular intervals and before a paused save. */
static uint32_t runs[RNR_PERIOD][9];
static unsigned run_count;
EM_JS(void, archive, (const uint32_t *data, unsigned count), {
    Module['rnrTimeline'].archive(data, count);
});
EMSCRIPTEN_KEEPALIVE void rnr_timeline_flush(void) {
    /* A storage error can stop the worker and flush again immediately. */
    unsigned count = run_count;
    run_count = 0;
    if (count) archive(&runs[0][0],count);
}
static void confirm(uint32_t tick, const RnrFrameInput *frame) {
    uint32_t *last = run_count ? runs[run_count-1] : NULL;
    if (last && !memcmp(last+1,frame,8*sizeof(uint32_t))) ++last[0];
    else {
        uint32_t *run = runs[run_count++];
        run[0] = 1;
        memcpy(run+1,frame,8*sizeof(uint32_t));
    }
    if ((tick+1) % RNR_PERIOD == 0 || run_count == RNR_PERIOD) rnr_timeline_flush();
}
static int racing(void) { return rnr_render_count() != 0; }
static int save(unsigned slot) {
    size_t size = rnr_session_size();
    return rnr_session_write(pool+slot*size,size);
}
static int restore(unsigned slot) {
    size_t size = rnr_session_size();
    return rnr_session_read(pool+slot*size,size);
}
static int execute(const uint32_t *held, const uint32_t *tap, int replay) {
    int flags = rnr_play_step(held[0],held[1],held[2],held[3],tap[0],tap[1],tap[2],tap[3],replay);
    if (flags < 0) return -1;
    return flags & 1 ? (int)rnr_read_audio() : 0;
}
static uint32_t last_hash;
static uint32_t hash(void) { return last_hash; }
static int advance(const RnrFrameInput *frame, int replay, uint32_t tick) {
    int frames = execute(frame->held,frame->tapped,replay);
    if (frames < 0) return 0;
    if (frames) on_frame(tick,replay,(unsigned)frames);
    if ((tick+1) % RNR_PERIOD == 0) {
        unsigned slot = RNR_RING + 2 + (((tick+1)/RNR_PERIOD) & 1);
        if (!save(slot)) return 0;
        last_hash = rnr_session_hash();
        on_anchor(tick+1,slot,last_hash);
    }
    return 1;
}
static const RnrTimelineHost live = {
    racing, save, restore, advance, hash, send_packet, confirm, on_rewind, on_sample, on_mismatch
};

/* The same controller can drive a deterministic ROM-free simulation in
   regression tests. The family worker always supplies a live slot pool. */
EM_JS(int, test_racing, (void), { return +Module['rnrTimeline'].racing(); });
EM_JS(int, test_save, (unsigned slot), { Module['rnrTimeline'].save(slot); return 1; });
EM_JS(int, test_restore, (unsigned slot), { Module['rnrTimeline'].restore(slot); return 1; });
EM_JS(int, test_advance, (const RnrFrameInput *r, int replay, uint32_t tick), {
    Module['rnrTimeline'].simulate(r, !!replay, tick >>> 0);
    return 1;
});
EM_JS(uint32_t, test_hash, (void), { return Module['rnrTimeline'].checkedHash(); });
EM_JS(void, test_confirm, (uint32_t tick, const RnrFrameInput *r), {
    Module['rnrTimeline'].confirmedInput(tick >>> 0, r);
});
static const RnrTimelineHost synthetic = {
    test_racing, test_save, test_restore, test_advance, test_hash, send_packet,
    test_confirm, on_rewind, on_sample, on_mismatch
};

EMSCRIPTEN_KEEPALIVE const RnrTimelineStatus *rnr_timeline_open(
        uint8_t *slots, unsigned seats, unsigned local, uint32_t start, unsigned delay,
        unsigned window, unsigned menu_delay, int observer, int adaptive) {
    size_t bytes = (RNR_RING+4) * rnr_session_size(), end = emscripten_get_heap_size();
    if (slots && (((uintptr_t)slots & 7u) || bytes > end || (uintptr_t)slots > end-bytes)) return NULL;
    if (!rnr_timeline_init(slots ? &live : &synthetic,seats,local,start,delay,window,
                           menu_delay,observer,adaptive)) return NULL;
    pool = slots;
    run_count = 0;
    return rnr_timeline_status();
}
EMSCRIPTEN_KEEPALIVE RnrPacket *rnr_timeline_packet(void) { return &incoming; }
EMSCRIPTEN_KEEPALIVE int rnr_timeline_accept(unsigned mask) {
    return rnr_timeline_receive(&incoming,mask);
}
EMSCRIPTEN_KEEPALIVE uint32_t *rnr_timeline_controls(void) { return controls; }
EMSCRIPTEN_KEEPALIVE int rnr_timeline_step_frame(int tapped) {
    return rnr_timeline_step(controls,tapped ? controls+4 : NULL);
}
EMSCRIPTEN_KEEPALIVE int rnr_timeline_stop(void) {
    if (!rnr_timeline_pause()) return 0;
    rnr_timeline_flush();
    return 1;
}
EMSCRIPTEN_KEEPALIVE const RnrFrameInput *rnr_timeline_inspect(uint32_t tick) {
    return rnr_timeline_row(tick);
}

/* The caller validates the journal and yields between bounded chunks to
   let a browser cancel a long recovery. Drain PCM even on muted ticks. */
EMSCRIPTEN_KEEPALIVE int rnr_timeline_replay(unsigned count) {
    if (!count || count > 32) return 0;
    for (unsigned i = 0; i < 8; ++i) if (controls[i] & ~0xfff0u) return 0;
    for (unsigned i = 0; i < count; ++i) if (execute(controls,controls+4,1) < 0) return 0;
    return 1;
}
