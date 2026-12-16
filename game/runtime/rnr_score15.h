#ifndef RNR_SCORE15_H
#define RNR_SCORE15_H
#include "rnr_mixer15.h"
#include "rnr_channel15.h"
#ifdef __cplusplus
extern "C" {
#endif
typedef struct {
    uint64_t at;
    uint8_t reg, value;
} RnrWrite15;

typedef struct {
    RnrMixer15 mixer;
    Channel15 voice[8];
    uint64_t at, timer;
    uint32_t random;
    uint8_t envelopes[252], flags[32];
    uint8_t phase, command, parameter, acknowledged;
    uint8_t event, resume, index, beat, keyOn, keyOff, tempo, divider, pending, carry;
    uint8_t master, first, arg[2], next, count;
    RnrWrite15 writes[8];
} RnrScore15;

/* Begin at cold installation time. Ticks use the 1/32 sample clock.
   Port 2 is the command/acknowledgment, port 3 its parameter. */
void rnr_score15_reset(RnrScore15 *s, uint64_t ticks);
void rnr_score15_write(RnrScore15 *s, unsigned port, uint8_t value);
uint8_t rnr_score15_read(const RnrScore15 *s, unsigned port);
int rnr_score15_valid(const RnrScore15 *s);
int rnr_score15_until(RnrScore15 *s, uint8_t *ram, uint64_t ticks, RnrMixer15Sink sink, void *context);
#ifdef __cplusplus
}
#endif
#endif
