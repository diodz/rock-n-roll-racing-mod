/* Exercise the actual timeline with a tiny deterministic stand-in for the
   simulation. The confirmed input stream must reconstruct the live digest
   exactly once, regardless of prediction depth or redelivered packets. */
#include "rnr_timeline.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define CHECK(cond) do { if (!(cond)) { \
    fprintf(stderr, "timeline line %d: %s\n", __LINE__, #cond); exit(EXIT_FAILURE); \
} } while (0)

enum { GAS = 0x8000, ACTION = 0x4000, LEFT = 0x200, RIGHT = 0x100 };
static const uint32_t zero[4] = {0};
static struct {
    uint32_t state, committed, next, slots[RNR_RING], valid;
    uint32_t rewound, replayed, restored, sampled, samples;
    uint32_t mismatches, peer_hash, peer_mask, mismatch_tick;
    uint32_t repairs, replies;
    int racing, end_on_action;
    RnrPacket vote, outgoing;
} sim;
static const RnrTimelineStatus *status;

static uint32_t digest(uint32_t before, const RnrFrameInput *in, uint32_t tick) {
    uint32_t n = before ^ tick;
    for (unsigned i = 0; i < RNR_PAD_COUNT; ++i) {
        n = (n ^ in->held[i]) * UINT32_C(16777619);
        n = (n ^ in->tapped[i]) * UINT32_C(16777619);
    }
    return n;
}
static int racing(void) { return sim.racing; }
static uint32_t hash(void) { return sim.state; }
static int save(unsigned slot) {
    CHECK(slot < RNR_RING);
    sim.slots[slot] = sim.state;
    sim.valid |= 1u << slot;
    return 1;
}
static int restore(unsigned slot) {
    CHECK(slot < RNR_RING && (sim.valid & (1u << slot)));
    sim.state = sim.slots[slot];
    ++sim.restored;
    return 1;
}
static int advance(const RnrFrameInput *in, int replay, uint32_t tick) {
    if (replay) ++sim.replayed;
    if (sim.end_on_action && (in->held[1] & ACTION)) sim.racing = 0;
    sim.state = digest(sim.state,in,tick);
    return 1;
}
static void confirm(uint32_t tick, const RnrFrameInput *in) {
    CHECK(tick == sim.next);
    ++sim.next;
    sim.committed = digest(sim.committed,in,tick);
}
static void send_packet(const RnrPacket *p, int reliable) {
    if (p->type == RNR_INPUT) {
        CHECK(p->count && p->count <= RNR_HISTORY);
        if (reliable) ++sim.replies;
        sim.outgoing = *p;
    } else {
        CHECK(reliable);
        if (p->type == RNR_HASH) sim.vote = *p;
        else {
            CHECK(p->type == RNR_REPAIR);
            ++sim.repairs;
        }
    }
}
static void on_rewind(uint32_t tick) { sim.rewound = tick; }
static void sample(uint32_t tick) { sim.sampled = tick; ++sim.samples; }
static void mismatch(uint32_t tick, uint32_t mine, uint32_t remote, unsigned mask) {
    CHECK(mine == sim.vote.hash);
    sim.mismatch_tick = tick;
    sim.peer_hash = remote;
    sim.peer_mask = mask;
    ++sim.mismatches;
}
static const RnrTimelineHost host = {
    racing, save, restore, advance, hash, send_packet, confirm, on_rewind, sample, mismatch
};

static void start(unsigned seats, unsigned mask, uint32_t tick, int observer, int adaptive) {
    memset(&sim,0,sizeof(sim));
    sim.racing = 1;
    sim.next = tick;
    sim.state = sim.committed = UINT32_C(2166136261);
    CHECK(rnr_timeline_init(&host,seats,mask,tick,2,RNR_MAX_WINDOW,3,observer,adaptive));
    status = rnr_timeline_status();
    CHECK(status->tick == tick && status->confirmed == tick && status->agreed == tick);
    CHECK(!status->frozen && !status->rollbacks && !status->mismatches);
}
static RnrPacket inputs(unsigned mask, uint32_t start_tick, unsigned count) {
    RnrPacket p = {0};
    p.type = RNR_INPUT;
    p.mask = mask;
    p.start = p.tick = p.ack = start_tick;
    p.count = count;
    p.lag = RNR_UNKNOWN_LAG;
    return p;
}

static void validation(void) {
    CHECK(!rnr_timeline_init(&host,1,1,0,2,10,3,0,0));
    CHECK(!rnr_timeline_init(&host,5,1,0,2,10,3,0,0));
    CHECK(!rnr_timeline_init(&host,2,4,0,2,10,3,0,0));
    CHECK(!rnr_timeline_init(&host,2,1,UINT32_MAX,2,10,3,0,0));
    start(4,5,20,0,0);
    RnrPacket p = inputs(10,20,2);
    p.rows[0][1] = LEFT;
    CHECK(!rnr_timeline_receive(&p,2));        /* wrong sender */
    p.mask = 6;
    CHECK(!rnr_timeline_receive(&p,6));        /* also claims our P3 */
    p.mask = 10;
    p.rows[1][3] = UINT32_C(0x00010000);      /* malformed second tap */
    CHECK(!rnr_timeline_receive(&p,10));
    CHECK(rnr_timeline_row(20)->known == 5);
    p.rows[1][3] = ACTION;
    p.ack = 21;
    CHECK(!rnr_timeline_receive(&p,10));
    p.ack = 20;
    p.count = RNR_HISTORY+1;
    CHECK(!rnr_timeline_receive(&p,10));
    p.count = 2;
    CHECK(rnr_timeline_receive(&p,10));
    CHECK(rnr_timeline_receive(&p,10));        /* identical duplicates are safe */
    p.start = 21;
    p.rows[0][3] = RIGHT;
    CHECK(!rnr_timeline_receive(&p,10));
    CHECK(rnr_timeline_row(21)->held[3] == ACTION && !rnr_timeline_row(22));
    p = inputs(10,19,1);
    CHECK(!rnr_timeline_receive(&p,10));
    p = inputs(10,20+65,1);
    CHECK(!rnr_timeline_receive(&p,10));
    p = inputs(10,20,RNR_HISTORY);
    p.start = UINT32_MAX - 2;
    CHECK(!rnr_timeline_receive(&p,10));       /* start + count must not wrap */
    p = inputs(10,22,1);
    p.rows[0][0] = GAS;
    CHECK(!rnr_timeline_receive(&p,10));       /* a non-owner column */
}

static void menu_stall(void) {
    const uint32_t press[4] = {0,0,ACTION,0};
    start(4,5,0,0,0);
    sim.racing = 0;
    CHECK(!rnr_timeline_step(zero,NULL));
    CHECK(!rnr_timeline_step(zero,NULL));
    CHECK(!rnr_timeline_step(zero,press));     /* queued beyond menu delay */
    CHECK(status->tick == 0 && !sim.samples && !status->predicted && sim.repairs);
    RnrPacket p = inputs(10,0,6);
    CHECK(rnr_timeline_receive(&p,10));
    for (int i = 0; i < 6; ++i) CHECK(rnr_timeline_step(zero,NULL) == 1);
    CHECK(sim.samples == 1 && sim.sampled == 4);
    CHECK(rnr_timeline_row(4)->tapped[2] == ACTION && !rnr_timeline_row(5)->tapped[2]);
    CHECK(sim.next == 6 && sim.state == sim.committed);
}

static void correction(void) {
    start(2,1,58,0,0);
    RnrPacket p = inputs(2,58,1);
    p.rows[0][1] = GAS | LEFT | ACTION | ((uint32_t)ACTION << 16);
    CHECK(rnr_timeline_receive(&p,2));
    for (int i = 0; i < 8; ++i) CHECK(rnr_timeline_step(zero,NULL) == 1);
    CHECK(status->tick == 66 && status->confirmed == 59 && !sim.vote.type);
    CHECK(rnr_timeline_row(59)->held[1] == (GAS|LEFT) && !rnr_timeline_row(59)->tapped[1]);

    /* An early vote references the true tick 59, not the prediction. */
    RnrFrameInput actual = {0};
    actual.held[1] = RIGHT;
    RnrPacket vote = {0};
    vote.type = RNR_HASH;
    vote.tick = 60;
    vote.mask = 2;
    vote.hash = digest(sim.committed,&actual,59);
    CHECK(rnr_timeline_receive(&vote,2));
    p = inputs(2,62,5);
    CHECK(rnr_timeline_receive(&p,2));
    p = inputs(2,59,3);
    p.rows[0][1] = RIGHT;
    CHECK(rnr_timeline_receive(&p,2));
    CHECK(rnr_timeline_step(zero,NULL) == (7*2+1));
    CHECK(status->rollbacks == 1 && status->max_depth == 7 && sim.replayed == 7);
    CHECK(sim.restored == 1 && sim.rewound == 59 && sim.state == sim.committed);
    CHECK(status->agreed == 60 && status->agreed_hash == vote.hash);
    CHECK(sim.vote.hash == vote.hash && sim.vote.tick == 60 && !sim.mismatches);
}

static void corrected_menu(void) {
    start(2,1,0,0,0);
    sim.end_on_action = 1;
    for (int i = 0; i < 9; ++i) CHECK(rnr_timeline_step(zero,NULL) == 1);
    RnrPacket p = inputs(2,0,3);
    p.rows[2][1] = ACTION;
    CHECK(rnr_timeline_receive(&p,2));
    /* One replay exited the race. Do not predict six more menu presses. */
    CHECK(rnr_timeline_step(zero,NULL) == (1 << 1));
    CHECK(sim.rewound == 2 && !sim.racing && sim.replayed == 1);
    CHECK(status->tick == 3 && status->confirmed == 3 && sim.state == sim.committed);
    p = inputs(2,3,1);
    CHECK(rnr_timeline_receive(&p,2));
    CHECK(rnr_timeline_step(zero,NULL) == 1 && status->confirmed == 4);
}

static void ring_wrap(void) {
    start(2,1,0,0,0);
    for (unsigned round = 0; round < 32; ++round) {
        const uint32_t t = status->tick;
        for (unsigned j = 0; j < RNR_MAX_WINDOW; ++j) CHECK(rnr_timeline_step(zero,NULL) == 1);
        CHECK(rnr_timeline_step(zero,NULL) == 0);
        CHECK(status->confirmed == t && status->tick == t+RNR_MAX_WINDOW);
        RnrPacket p = inputs(2,t,RNR_HISTORY);
        p.rows[0][1] = GAS;
        CHECK(rnr_timeline_receive(&p,2));
        p = inputs(2,t+RNR_HISTORY,RNR_MAX_WINDOW+1-RNR_HISTORY);
        CHECK(rnr_timeline_receive(&p,2));
        CHECK(rnr_timeline_step(zero,NULL) == (RNR_MAX_WINDOW*2+1));
        CHECK(sim.rewound == t && sim.next == status->tick && sim.committed == sim.state);
        if (sim.vote.tick > status->agreed) {
            sim.vote.mask = 2;
            CHECK(rnr_timeline_receive(&sim.vote,2));
            CHECK(status->agreed == sim.vote.tick);
        }
    }
    CHECK(status->rollbacks == 32 && status->max_depth == RNR_MAX_WINDOW);
    CHECK(status->rows < 160 && !rnr_timeline_row(0));
    RnrPacket repair = {0};
    repair.type = RNR_REPAIR;
    repair.mask = 2;
    repair.missing = 1;
    CHECK(!rnr_timeline_receive(&repair,2));    /* already evicted */
    repair.start = status->tick-1;
    CHECK(rnr_timeline_receive(&repair,2) && sim.replies == 1);
    CHECK(!rnr_timeline_receive(&repair,2));    /* same sender and clock */
    CHECK(sim.outgoing.start == repair.start);
    CHECK(rnr_timeline_step(zero,NULL) == 1);
    CHECK(rnr_timeline_pause());
    CHECK(status->frozen && status->tick == status->confirmed && sim.state == sim.committed);
}

static void agreement(void) {
    start(2,3,0,1,0);
    for (int i = 0; i < RNR_PERIOD; ++i) CHECK(rnr_timeline_step(zero,NULL) == 1);
    CHECK(!status->agreed);                   /* still waiting for observer */
    RnrPacket first = sim.vote;
    first.mask = 0;
    for (int i = 0; i < RNR_PERIOD; ++i) CHECK(rnr_timeline_step(zero,NULL) == 1);
    RnrPacket second = sim.vote;
    second.mask = 0;
    CHECK(rnr_timeline_receive(&second,0) && !status->agreed);
    CHECK(rnr_timeline_receive(&first,0) && status->agreed == 2*RNR_PERIOD);
    CHECK(status->agreed_hash == second.hash);
    CHECK(!rnr_timeline_receive(&first,0));
    for (int i = 0; i < RNR_PERIOD; ++i) CHECK(rnr_timeline_step(zero,NULL) == 1);
    RnrPacket bad = sim.vote;
    bad.mask = 0;
    bad.hash ^= 1u;
    CHECK(rnr_timeline_receive(&bad,0));
    CHECK(status->frozen && status->mismatches == 1 && sim.mismatches == 1);
    CHECK(sim.mismatch_tick == 3*RNR_PERIOD && sim.peer_mask == 0 && sim.peer_hash == bad.hash);
    CHECK(!rnr_timeline_step(zero,NULL) && !rnr_timeline_receive(&bad,0));
    /* An early vote is immutable even if a second packet would agree. */
    start(2,3,0,1,0);
    CHECK(rnr_timeline_receive(&first,0));
    CHECK(rnr_timeline_receive(&first,0));
    first.hash ^= 1u;
    CHECK(!rnr_timeline_receive(&first,0));
    for (int i = 0; i < RNR_PERIOD; ++i) CHECK(rnr_timeline_step(zero,NULL) == 1);
    CHECK(status->agreed == RNR_PERIOD && !status->mismatches);
    start(2,2,2*RNR_PERIOD,0,0);
    CHECK(rnr_timeline_step(zero,NULL) == 1);
}

static void pacing(void) {
    start(2,1,0,0,0);
    for (uint32_t t = 0; t < 30; ++t) {
        RnrPacket p = inputs(2,t,1);
        p.tick = p.ack = t < 5 ? 0 : t-5;
        p.seq = t+1;
        p.lag = 1;
        CHECK(rnr_timeline_receive(&p,2));
        /* Old progress reports cannot override the peer's current lag. */
        --p.seq;
        p.lag = 5;
        CHECK(rnr_timeline_receive(&p,2));
        CHECK(rnr_timeline_step(zero,NULL) == (t < 29));
    }
    CHECK(status->paced == 1 && !status->stalls && status->tick == 29);
    CHECK(sim.outgoing.lag == 5);
    CHECK(rnr_timeline_step(zero,NULL) == 1 && status->confirmed == 30);
}

static void adaptive_delay(void) {
    start(2,1,0,0,1);
    for (int i = 0; i < 120; ++i) CHECK(rnr_timeline_step(zero,NULL) >= 0);
    CHECK(status->tick == RNR_MAX_WINDOW && status->stalls == 120-RNR_MAX_WINDOW && status->delay == 3);
    start(2,3,0,0,1);
    for (int i = 0; i < 359; ++i) CHECK(rnr_timeline_step(zero,NULL) == 1);
    CHECK(status->delay == 2);
    CHECK(rnr_timeline_step(zero,NULL) == 1 && status->delay == 1);
    CHECK(status->agreed == 360 && status->agreed_hash == sim.committed);
}

/* Two remote devices, one with two seats. Complete inputs isolate the lag
   feedback from actual local stalls. A repeated seq cannot refresh it. */
static void remote_step(int lag, int fresh, uint32_t pad) {
    uint32_t t = status->tick;
    RnrPacket p = inputs(2,t,1);
    p.seq = t+1;
    p.lag = 1;
    CHECK(rnr_timeline_receive(&p,2));
    p.mask = 12;
    p.lag = lag;
    if (!fresh) p.seq = 60;
    for (int i = 0; i < 4; ++i) CHECK(rnr_timeline_receive(&p,12));
    uint32_t held[4] = {pad};
    CHECK(rnr_timeline_step(held,NULL) == 1);
}

static void delay_feedback(void) {
    start(4,1,0,0,1);
    for (int i = 0; i < 59; ++i) remote_step(7,1,0);
    CHECK(status->delay == 2);
    remote_step(7,1,LEFT);
    CHECK(status->delay == 3);
    remote_step(1,1,RIGHT);
    CHECK(rnr_timeline_row(61)->tapped[0] == LEFT);
    CHECK(rnr_timeline_row(62)->held[0] == LEFT && !rnr_timeline_row(62)->tapped[0]);
    CHECK(rnr_timeline_row(63)->tapped[0] == RIGHT);
    for (int i = 61; i < 420; ++i) remote_step(8,0,0);
    CHECK(status->delay == 2);
    /* No new row is available on the shortening tick. Keep that tap. */
    remote_step(1,1,ACTION);
    remote_step(1,1,0);
    CHECK(sim.sampled == 423 && sim.samples == 3);
    CHECK(!rnr_timeline_row(423)->held[0] && rnr_timeline_row(423)->tapped[0] == ACTION);
    CHECK(!status->rollbacks && !status->stalls && !status->paced);

    start(4,1,0,0,1);
    for (int i = 0; i < 60; ++i) remote_step(8,1,0);
    CHECK(status->delay == 3);
    for (int i = 60; i < 480; ++i) remote_step(8,0,0);
    CHECK(status->delay == 2); /* Old feedback expired despite duplicate packets. */

    start(4,1,0,0,1);
    sim.racing = 0;
    for (int i = 0; i < 360; ++i) remote_step(8,1,0);
    CHECK(status->delay == 2);
    sim.racing = 1;
    for (int i = 0; i < 60; ++i) remote_step(i == 20 ? 8 : 1,1,0);
    CHECK(status->delay == 2);
    start(4,1,0,0,0);
    for (int i = 0; i < 120; ++i) remote_step(8,1,0);
    CHECK(status->delay == 2);
}

int main(void) {
    validation();
    menu_stall();
    correction();
    corrected_menu();
    ring_wrap();
    agreement();
    pacing();
    adaptive_delay();
    delay_feedback();
    puts("PASS native rollback, packet validation, correction, repairs, agreement and pause");
    return 0;
}
