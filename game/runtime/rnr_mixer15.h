#ifndef RNR_MIXER15_H
#define RNR_MIXER15_H

#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

/* Native eight-channel player. The caller owns the 64 KiB bank, including
   the live voice stream and echo delay. Start with zeroed RAM. Snapshot the
   bank and this pointer-free state together, including any partial sample. */
typedef struct {
    int16_t wave[12];                    /* three decoded groups */
    int16_t level, calculated;
    uint16_t position, block;
    uint8_t offset, cursor, mode, delay, amplitude, active;
} RnrVoice15;

typedef struct {
    uint64_t ticks, frames, groups;
    uint8_t regs[128];
    RnrVoice15 voices[8];
    int16_t history[8][2], dry[2], send[2], sample;
    int32_t wet[2];
    uint16_t delay_address, delay_bytes, delay_offset, counter, noise;
    uint16_t directory_entry, next, pitch;
    uint8_t delay_page, write_echo, head;
    uint8_t directory, source, header, packed, attack;
    uint8_t key_on, pending, key_off, modulate, use_noise, echo;
    uint8_t level, output, ends, loop;
} RnrMixer15;

typedef void (*RnrMixer15Sink)(void *context, int16_t left, int16_t right);

void rnr_mixer15_reset(RnrMixer15 *m);
int rnr_mixer15_valid(const RnrMixer15 *m);

/* Render [m->ticks,ticks) in units of 1/32 of one stereo sample. Apply
   parameter changes and sample bank writes at that exact boundary. The
   first pair is delivered at tick 28, then every 32 ticks. A NULL sink
   advances identical state without playback. Never reenter from the sink. */
int rnr_mixer15_until(RnrMixer15 *m, uint8_t *ram, uint64_t ticks,
                      RnrMixer15Sink sink, void *context);
void rnr_mixer15_write(RnrMixer15 *m, uint8_t reg, uint8_t value);
uint8_t rnr_mixer15_read(const RnrMixer15 *m, uint8_t reg);

#ifdef __cplusplus
}
#endif
#endif
