#ifndef RNR_LIBRARY_H
#define RNR_LIBRARY_H

#include <stdint.h>

#ifdef RNR_LIBRARY
#include "rnr_library_layout.h"

/* The pointer names a compact verified store. The machine's rom_size field
   remains the logical bus span so old save files retain the same ABI. */
int rnr_library_init(const uint8_t *store);
unsigned rnr_library_at(unsigned offset);
uint8_t rnr_library_byte(const uint8_t *store, unsigned offset);
void rnr_library_copy(const uint8_t *store, unsigned offset, uint8_t *out, unsigned length);
#define RNR_TABLE(store, offset) ((store) + rnr_library_at(offset))
#define RNR_BUS_DATA(store, offset) rnr_library_byte(store, offset)
#else
#define RNR_TABLE(store, offset) ((store) + (offset))
#define RNR_BUS_DATA(store, offset) ((store)[offset])
#endif
#endif
