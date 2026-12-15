#ifndef RNR_SESSION_H
#define RNR_SESSION_H

#include "rnr_app_core.h"

/* One running game per WebAssembly module, with local or timeline inputs. */
int rnr_session_init(RockNRollRacingRecomp *instance, int restart);
size_t rnr_session_size(void);
int rnr_session_write(void *data, size_t size);
int rnr_session_write_hashed(void *data, size_t size, uint32_t *hash);
int rnr_session_read(const void *data, size_t size);
uint32_t rnr_session_hash(void);
int rnr_play_step(uint16_t a, uint16_t b, uint16_t c, uint16_t d,
                  uint16_t pa, uint16_t pb, uint16_t pc, uint16_t pd, int replay);

#endif
