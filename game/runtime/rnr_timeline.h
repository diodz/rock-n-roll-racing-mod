#ifndef RNR_TIMELINE_H
#define RNR_TIMELINE_H

#include <stdint.h>

/* One timeline per simulation worker. Boundaries exclude the next tick.
   This layer has no filesystem, clock, network or presentation dependencies. */
enum { RNR_PAD_COUNT=4, RNR_RING=16, RNR_HISTORY=9, RNR_PERIOD=60,
       RNR_LEAD=16, RNR_MAX_WINDOW=12, RNR_UNKNOWN_LAG=99 };
enum { RNR_INPUT=1, RNR_REPAIR, RNR_HASH };
/* Auto gas is a per-seat preference. It can be held and predicted but
   never tapped or mistaken for a physical button. */
enum { RNR_PAD_BUTTONS=0xfff0, RNR_PAD_AUTO_GAS=8, RNR_PAD_HELD=RNR_PAD_BUTTONS|RNR_PAD_AUTO_GAS };
typedef struct {
    uint32_t type, mask, tick, ack, start, count, seq;
    int32_t lag;
    uint32_t missing, hash;
    /* Indexed by absolute seat. Low 16 bits held, high 16 tapped. */
    uint32_t rows[RNR_HISTORY][RNR_PAD_COUNT];
} RnrPacket;
typedef struct {
    uint32_t tick, confirmed, agreed, agreed_hash, delay, frozen;
    uint32_t rollbacks, replayed, max_depth, predicted, stalls, repairs, mismatches, paced;
    uint32_t rows, next_sample;
} RnrTimelineStatus;
typedef struct {
    uint32_t held[RNR_PAD_COUNT], tapped[RNR_PAD_COUNT], known;
} RnrFrameInput;
typedef struct {
    int (*racing)(void);
    int (*save)(unsigned slot);
    int (*restore)(unsigned slot);
    int (*advance)(const RnrFrameInput *input, int replay, uint32_t tick);
    uint32_t (*hash)(void);
    void (*send)(const RnrPacket *packet, int reliable);
    void (*confirm)(uint32_t tick, const RnrFrameInput *input);
    void (*rewind)(uint32_t tick);
    void (*sample)(uint32_t tick);
    void (*mismatch)(uint32_t tick, uint32_t mine, uint32_t remote, unsigned mask);
} RnrTimelineHost;

int rnr_timeline_init(const RnrTimelineHost *host, unsigned seats, unsigned local_mask,
                      uint32_t start, unsigned delay, unsigned window, unsigned menu_delay,
                      int observer, int adaptive);
const RnrTimelineStatus *rnr_timeline_status(void);
const RnrFrameInput *rnr_timeline_row(uint32_t tick);
int rnr_timeline_receive(const RnrPacket *packet, unsigned authenticated_mask);
/* Bit 0 means advanced. Upper bits give replay count. Negative on failure.
   When tapped is NULL, infer rising edges from the previous sample. */
int rnr_timeline_step(const uint32_t held[4], const uint32_t tapped[4]);
int rnr_timeline_pause(void);
#endif
