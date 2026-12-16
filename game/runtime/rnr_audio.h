#ifndef RNR_AUDIO_H
#define RNR_AUDIO_H

#include "v10_2_apu.h"

#ifdef RNR_LIBRARY
#ifdef __cplusplus
extern "C" {
#endif
int rnr_audio_install(const uint8_t *data, unsigned address, unsigned length, int start);
int rnr_audio_save(void *data, size_t capacity);
int rnr_audio_restore(const void *data, size_t size, uint64_t clock);
#ifdef RNR_NATIVE_ONLY
int rnr_audio_bind(const uint8_t *store);
/* The native score advances directly during rollback. There is no
   speculative bus log or second copy of the samples to maintain. */
static inline void rnr_audio_reset(void) {}
static inline void rnr_audio_begin(JSV10_2Apu *apu, uint64_t frame, int replay) {
    (void)apu; (void)frame; (void)replay;
}
static inline void rnr_audio_sample(int16_t left, int16_t right) {
    (void)left; (void)right;
}
static inline int rnr_audio_end(JSV10_2Apu *apu, JSV10_2AudioSink sink, void *context) {
    (void)sink; (void)context;
    return apu && !apu->failed;
}
#else
void rnr_audio_reset(void);
void rnr_audio_begin(JSV10_2Apu *apu, uint64_t frame, int replay);
void rnr_audio_sample(int16_t left, int16_t right);
int rnr_audio_end(JSV10_2Apu *apu, JSV10_2AudioSink sink, void *context);
#endif
JSV10_2ApuResult rnr_audio_sync(JSV10_2Apu *apu, uint64_t clock);
JSV10_2ApuResult rnr_audio_bus(JSV10_2Apu *apu, uint64_t clock);
JSV10_2ApuResult rnr_audio_read(JSV10_2Apu *apu, uint8_t port, uint8_t *value);
JSV10_2ApuResult rnr_audio_write(JSV10_2Apu *apu, uint8_t port, uint8_t value);
#ifdef __cplusplus
}
#endif
#else
#define rnr_audio_sync js_v10_2_apu_sync
#define rnr_audio_bus js_v10_2_apu_sync_bus
#define rnr_audio_read js_v10_2_apu_cpu_read
#define rnr_audio_write js_v10_2_apu_cpu_write
#endif
#endif
