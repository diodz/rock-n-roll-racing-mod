#include "rnr_timeline.h"
#include <string.h>

/* A remote batch can start up to 64 ticks ahead and carry the sender's
   16-tick menu lead. Keep 120 confirmed ticks for repair, plus speculation.
   Never let a missing vote evict an older, incomplete agreement. */
enum { ROWS=256, KEEP=120, FUTURE=64, VOTES=64, OBSERVER=16 };
_Static_assert(ROWS > KEEP + RNR_MAX_WINDOW + FUTURE + RNR_LEAD, "input ring too small");
_Static_assert(RNR_RING > RNR_MAX_WINDOW, "snapshot ring too small");

typedef struct {
    RnrFrameInput input;
    uint32_t tick, hash;
    int valid;
} Row;
typedef struct {
    uint32_t tick, mine, seen, hashes[16];
    int ready, complete;
} Vote;
typedef struct {
    uint32_t tick, seq, samples, last_reply, received;
    double age;
    int remote, active, replied;
} Peer;

static struct {
    RnrTimelineHost host;
    RnrTimelineStatus status;
    uint32_t all, local, start, clock, rewind, last_request;
    unsigned window, menu_delay;
    struct {
        unsigned frames, elevated, high, slow, stable;
    } pressure;
    int observer, adaptive;
    uint32_t sampled[4], pending[4];
    Row rows[ROWS];
    Vote votes[VOTES];
    Peer peers[16];
} net;
static RnrTimelineStatus *const state = &net.status;

const RnrTimelineStatus *rnr_timeline_status(void) { return state; }

static Row *lookup(uint32_t tick) {
    Row *r = &net.rows[tick % ROWS];
    return r->valid && r->tick == tick ? r : NULL;
}

const RnrFrameInput *rnr_timeline_row(uint32_t tick) {
    Row *r = lookup(tick);
    return r ? &r->input : NULL;
}

static Row *row(uint32_t tick) {
    Row *r = &net.rows[tick % ROWS];
    if (!r->valid || r->tick != tick) {
        if (!r->valid) ++state->rows;
        memset(r,0,sizeof(*r));
        r->valid = 1;
        r->tick = tick;
    }
    return r;
}

static void forget(Row *r) {
    if (r && r->valid) {
        r->valid = 0;
        --state->rows;
    }
}

static void write_local(const uint32_t *held, const uint32_t *tapped) {
    RnrFrameInput *frame = &row(state->next_sample++)->input;
    for (unsigned i = 0; i < 4; ++i) {
        if (!(net.local & (1u << i))) continue;
        frame->held[i] = held[i] & RNR_PAD_HELD;
        frame->tapped[i] = tapped ? tapped[i] & RNR_PAD_BUTTONS : 0;
    }
    frame->known |= net.local;
}

int rnr_timeline_init(const RnrTimelineHost *host, unsigned seats, unsigned local_mask,
                      uint32_t start, unsigned delay, unsigned window, unsigned menu_delay,
                      int observer, int adaptive) {
    if (!host || !host->racing || !host->save || !host->restore || !host->advance ||
        !host->hash || !host->send || !host->confirm || !host->rewind ||
        !host->sample || !host->mismatch || seats < 2 || seats > 4 ||
        local_mask >= (1u << seats) || start > UINT32_MAX - 256u) return 0;
    memset(&net,0,sizeof(net));
    net.host = *host;
    net.all = (1u << seats) - 1;
    net.local = local_mask;
    net.observer = observer || !local_mask;
    net.adaptive = adaptive;
    net.rewind = UINT32_MAX;
    net.last_request = UINT32_MAX - 9;
    net.start = state->tick = state->confirmed = state->agreed = state->next_sample = start;
    state->delay = delay < 1 ? 1 : delay > 3 ? 3 : delay;
    net.window = window < 1 ? 1 : window > RNR_MAX_WINDOW ? RNR_MAX_WINDOW : window;
    net.menu_delay = menu_delay < state->delay ? state->delay :
                     menu_delay > RNR_LEAD ? RNR_LEAD : menu_delay;
    for (unsigned i = 0; i < state->delay; ++i) write_local(net.sampled,NULL);
    return 1;
}

/* Match Math.round including negative halves. Ages are bounded to +/-16. */
static int rounded(double age) {
    int n = (int)age;
    return n + (age-n >= 0.5) - (age-n < -0.5);
}

static int oldest(void) {
    int worst = RNR_UNKNOWN_LAG;
    for (unsigned i = 1; i <= net.all; ++i) {
        const Peer *link = &net.peers[i];
        if (link->samples < 16) continue;
        int age = rounded(link->age);
        if (worst == RNR_UNKNOWN_LAG || age > worst) worst = age;
    }
    return worst;
}

static int pace(void) {
    if (net.clock % 30 || !net.host.racing()) return 0;
    int worst = oldest();
    if (worst == RNR_UNKNOWN_LAG || worst <= (int)state->delay + 1) return 0;
    for (unsigned i = 1; i <= net.all; ++i) {
        const Peer *link = &net.peers[i];
        if (link->samples >= 16 && rounded(link->age) == worst &&
            link->remote != RNR_UNKNOWN_LAG && worst - link->remote >= 3) return 1;
    }
    return 0;
}

static uint32_t packed(const RnrFrameInput *frame, unsigned i) {
    return frame->held[i] | (frame->tapped[i] << 16);
}

static void inputs(uint32_t start, int reliable) {
    RnrPacket p = {0};
    p.type = RNR_INPUT;
    p.mask = net.local;
    p.tick = state->tick;
    p.ack = state->confirmed;
    p.start = start;
    p.seq = reliable ? 0 : net.clock;
    p.lag = oldest();
    while (p.count < RNR_HISTORY && start + p.count < state->next_sample) {
        const RnrFrameInput *frame = rnr_timeline_row(start + p.count);
        if (!frame) return;
        for (unsigned i = 0; i < 4; ++i)
            if (net.local & (1u << i)) p.rows[p.count][i] = packed(frame,i);
        ++p.count;
    }
    if (p.count) net.host.send(&p,reliable);
}

static void sample(const uint32_t held[4], const uint32_t tapped[4]) {
    unsigned edges = 0;
    for (unsigned i = 0; i < 4; ++i) {
        if (!(net.local & (1u << i))) continue;
        uint32_t h = held[i] & RNR_PAD_HELD;
        net.pending[i] |= (tapped ? tapped[i] : h & ~net.sampled[i]) & RNR_PAD_BUTTONS;
        edges |= net.pending[i];
        net.sampled[i] = h;
    }
    uint32_t target = state->tick + state->delay, limit = target;
    if (!net.host.racing() && limit < state->tick + net.menu_delay)
        limit = state->tick + net.menu_delay;
    while (state->next_sample < target)
        write_local(row(state->next_sample-1)->input.held,NULL);
    if (state->next_sample <= limit) {
        write_local(net.sampled,net.pending);
        if (edges) net.host.sample(state->next_sample-1);
        memset(net.pending,0,sizeof(net.pending));
    }
    inputs(state->next_sample - net.start > RNR_HISTORY ?
           state->next_sample - RNR_HISTORY : net.start,0);
}

static Vote *vote(uint32_t tick) {
    Vote *v = &net.votes[(tick / RNR_PERIOD) % VOTES];
    if (v->tick != tick) {
        if (v->tick) return NULL;
        v->tick = tick;
    }
    return v;
}

static void compare(Vote *v) {
    if (!v->ready || state->frozen) return;
    unsigned seen = net.local ? net.local : OBSERVER;
    for (unsigned mask = 0; mask <= net.all; ++mask) {
        if (!(v->seen & (1u << mask))) continue;
        if (v->hashes[mask] != v->mine) {
            state->frozen = 1;
            ++state->mismatches;
            net.host.mismatch(v->tick,v->mine,v->hashes[mask],mask);
            return;
        }
        seen |= mask ? mask : OBSERVER;
    }
    v->complete = seen == (net.all | (net.observer ? OBSERVER : 0u));
    for (;;) {
        uint32_t next = state->agreed + RNR_PERIOD - state->agreed % RNR_PERIOD;
        Vote *pending = &net.votes[(next / RNR_PERIOD) % VOTES];
        if (pending->tick != next || !pending->complete) break;
        state->agreed = next;
        state->agreed_hash = pending->mine;
        memset(pending,0,sizeof(*pending));
    }
}

static void progress(Peer *link, const RnrPacket *p) {
    link->active = 1;
    if (p->tick > link->tick) link->tick = p->tick;
    if (!p->mask || p->seq <= link->seq || p->tick > state->tick + RNR_LEAD ||
        (uint64_t)p->tick + RNR_LEAD < state->tick) return;
    double age = (double)state->tick - p->tick;
    link->seq = p->seq;
    link->received = net.clock;
    if (!link->samples++) link->age = age;
    link->age += (age - link->age) / 8;
    link->remote = p->lag >= -RNR_LEAD && p->lag <= RNR_LEAD ? p->lag : RNR_UNKNOWN_LAG;
}

/* The channel supplies the seat mask independently of the message. Check
   the entire datagram before accepting any row or changing pacing state. */
int rnr_timeline_receive(const RnrPacket *p, unsigned mask) {
    if (!p || !net.all || state->frozen || p->mask != mask || mask > net.all ||
        (mask & net.local) || (!mask && (!net.observer || !net.local))) return 0;
    if (p->type == RNR_HASH) {
        if (p->tick <= state->agreed || p->tick % RNR_PERIOD ||
            p->tick > state->tick + FUTURE ||
            p->tick / RNR_PERIOD - state->agreed / RNR_PERIOD > VOTES) return 0;
        Vote *v = vote(p->tick);
        if (!v) return 0;
        /* A retransmission cannot replace a vote that arrived before
           this device finished correcting the same boundary. */
        if (v->seen & (1u << mask)) return v->hashes[mask] == p->hash;
        v->hashes[mask] = p->hash;
        v->seen |= 1u << mask;
        compare(v);
        return 1;
    }
    if (p->start < net.start) return 0;
    Peer *link = &net.peers[mask];
    if (p->type == RNR_REPAIR) {
        if (p->missing > net.all || !(p->missing & net.local) || p->start >= state->next_sample ||
            !lookup(p->start) || (link->replied && link->last_reply == net.clock)) return 0;
        link->replied = 1;
        link->last_reply = net.clock;
        inputs(p->start,1);
        return 1;
    }
    if (p->type != RNR_INPUT || p->ack > p->tick || p->ack < net.start ||
        p->tick > state->tick + FUTURE || !p->count || p->count > RNR_HISTORY ||
        (uint64_t)p->start + p->count > (uint64_t)p->tick + RNR_LEAD + 1) return 0;
    for (unsigned j = 0; j < p->count; ++j) {
        const RnrFrameInput *old = rnr_timeline_row(p->start+j);
        for (unsigned i = 0; i < 4; ++i) {
            uint32_t n = p->rows[j][i];
            if (!(mask & (1u << i))) {
                if (n) return 0;
                continue;
            }
            if ((n & 0x000f0007) ||
                (old && (old->known & (1u << i)) && n != packed(old,i))) return 0;
        }
    }
    progress(link,p);
    for (unsigned j = 0; j < p->count; ++j) {
        uint32_t t = p->start+j;
        if (t < state->confirmed) continue;
        RnrFrameInput *frame = &row(t)->input;
        for (unsigned i = 0; i < 4; ++i) {
            if (!(mask & (1u << i))) continue;
            uint32_t n = p->rows[j][i];
            if (t < state->tick && packed(frame,i) != n && t < net.rewind) net.rewind = t;
            frame->held[i] = n & 65535;
            frame->tapped[i] = n >> 16;
        }
        frame->known |= mask;
    }
    return 1;
}

static int confirm(void) {
    while (!state->frozen && state->confirmed < state->tick && state->confirmed < net.rewind) {
        uint32_t t = state->confirmed;
        Row *r = row(t);
        if (r->input.known != net.all) break;
        ++state->confirmed;
        net.host.confirm(t,&r->input);
        if (state->confirmed % RNR_PERIOD == 0) {
            Vote *v = vote(state->confirmed);
            if (!v) return 0;
            v->mine = r->hash;
            v->ready = 1;
            RnrPacket p = {0};
            p.type = RNR_HASH;
            p.mask = net.local;
            p.tick = state->confirmed;
            p.hash = r->hash;
            net.host.send(&p,1);
            compare(v);
        }
        if (t >= KEEP) forget(lookup(t-KEEP));
    }
    return 1;
}

/* Prediction is legal only on the track. Never repeat one-shot actions or
   step a shop while an earlier input remains speculative. */
static int run(int replay) {
    uint32_t t = state->tick;
    Row *r = row(t);
    if (r->input.known != net.all || t > state->confirmed) {
        if (!net.host.racing() || t - state->confirmed >= net.window) return 0;
        if (!net.host.save(t % RNR_RING)) return -1;
        const RnrFrameInput *previous = t ? rnr_timeline_row(t-1) : NULL;
        for (unsigned i = 0; i < 4; ++i) {
            if (!(net.all & (1u << i)) || (r->input.known & (1u << i))) continue;
            r->input.held[i] = previous ? previous->held[i] & (0x8f30|RNR_PAD_AUTO_GAS) : 0;
            r->input.tapped[i] = 0;
        }
        if (!replay) ++state->predicted;
    }
    if (!net.host.advance(&r->input,replay,t)) return -1;
    if (++state->tick % RNR_PERIOD == 0) r->hash = net.host.hash();
    return 1;
}

int rnr_timeline_pause(void) {
    if (!net.all) return 0;
    if (state->tick > state->confirmed) {
        if (!net.host.restore(state->confirmed % RNR_RING)) return 0;
        state->tick = state->confirmed;
        net.host.rewind(state->tick);
    }
    net.rewind = UINT32_MAX;
    state->frozen = 1;
    memset(net.pending,0,sizeof(net.pending));
    memset(net.sampled,0,sizeof(net.sampled));
    for (unsigned i = 0; i < ROWS; ++i)
        if (net.rows[i].tick >= state->tick) forget(&net.rows[i]);
    return 1;
}

static int ahead(void) {
    for (unsigned i = 0; i <= net.all; ++i) {
        const Peer *p = &net.peers[i];
        if (p->active && state->tick >= p->tick + RNR_LEAD) return 1;
    }
    return 0;
}

/* Sending further ahead helps the receiver, not just this device. Include
   the worst age reported by peers so a fast pair cannot hide a third
   driver's slower route. Only recent, sequenced progress counts, once per
   racing clock regardless of the number of packets or seats on a device. */
static void adapt(unsigned replayed, int stalled) {
    if (!net.adaptive) return;
    if (!net.host.racing()) {
        memset(&net.pressure,0,sizeof(net.pressure));
        return;
    }
    int age = 0;
    for (unsigned i = 1; i <= net.all; ++i) {
        const Peer *link = &net.peers[i];
        if (link->samples < 16 || net.clock - link->received > 8) continue;
        int local = rounded(link->age);
        if (local > age) age = local;
        if (link->remote != RNR_UNKNOWN_LAG && link->remote > age) age = link->remote;
    }
    unsigned depth = state->tick - state->confirmed;
    net.pressure.elevated += age >= 3 || depth >= 3 || replayed >= 3;
    net.pressure.high += age >= 5 || depth >= 5 || replayed >= 5;
    net.pressure.slow += stalled || replayed >= 6;
    if (++net.pressure.frames < RNR_PERIOD) return;

    /* One second of evidence to add a tick. Require six consecutive
       quieter seconds to drop one. The lower exit thresholds keep links
       near a boundary from cycling between delays. */
    unsigned target = 1, floor = 1;
    if (net.pressure.elevated >= 16) target = 2;
    if (net.pressure.high >= 16 || net.pressure.slow >= 4) target = 3;
    if (net.pressure.elevated >= 4) floor = 2;
    if (net.pressure.high >= 4 || net.pressure.slow) floor = 3;
    unsigned stable = state->delay > floor ? net.pressure.stable + 1 : 0;
    if (state->delay < target) ++state->delay;
    else if (stable == 6) {
        --state->delay;
        stable = 0;
    }
    memset(&net.pressure,0,sizeof(net.pressure));
    net.pressure.stable = stable;
}

int rnr_timeline_step(const uint32_t held[4], const uint32_t tapped[4]) {
    if (!held || !net.all || state->tick > UINT32_MAX - 256u) return -1;
    if (state->frozen) return 0;
    ++net.clock;
    if (!confirm()) return -1;
    if (state->frozen) return 0;
    int result = 0;
    if (net.rewind < state->tick) {
        uint32_t end = state->tick, depth = end - net.rewind;
        state->tick = net.rewind;
        net.rewind = UINT32_MAX;
        if (!net.host.restore(state->tick % RNR_RING)) return -1;
        net.host.rewind(state->tick);
        ++state->rollbacks;
        if (depth > state->max_depth) state->max_depth = depth;
        while (state->tick < end && !state->frozen) {
            int advanced = run(1);
            if (advanced < 0) return -1;
            if (!advanced) break;
            result += 2;
            ++state->replayed;
            if (!confirm()) return -1;
        }
    }
    if (state->frozen) return result;
    sample(held,tapped);
    int wait = ahead();
    int paced = !wait && pace();
    if (paced) ++state->paced;
    else {
        int advanced = wait ? 0 : run(0);
        if (advanced < 0) return -1;
        if (advanced) {
            result |= 1;
            if (!confirm()) return -1;
        } else {
            ++state->stalls;
        }
    }
    if (state->frozen) return result;
    unsigned missing = net.all & ~row(state->confirmed)->input.known;
    unsigned threshold = net.window < RNR_HISTORY-1 ? net.window : RNR_HISTORY-1;
    if (missing && (state->tick - state->confirmed >= threshold ||
                    (!(result & 1) && !net.host.racing())) && net.clock - net.last_request >= 8) {
        net.last_request = net.clock;
        ++state->repairs;
        RnrPacket p = {0};
        p.type = RNR_REPAIR;
        p.mask = net.local;
        p.start = state->confirmed;
        p.missing = missing;
        net.host.send(&p,1);
    }
    adapt((unsigned)result >> 1,!paced && !(result & 1));
    return result;
}
