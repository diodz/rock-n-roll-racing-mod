#ifndef RNR_ASSETS_H
#define RNR_ASSETS_H

#include "v10_2_machine.h"

#define RNR_PACK_LIMIT (2u * 1024u * 1024u)
#define RNR_PORTRAIT_FIRST 0x3fu
#define RNR_PORTRAIT_LAST 0x5bu

/* Owned by the frontend, separate from the serialized machine. */
typedef struct RnrAssets {
    uint8_t digest[32];
    char id[65];
    uint8_t laps[37]; /* Course IDs are one-based. Zero retains the original laps. */
    const uint8_t *gameplay; /* Optional validated settings in the owned pack. */
    const uint8_t *resource[RNR_PORTRAIT_LAST+1u];
    uint32_t source[RNR_PORTRAIT_LAST+1u];
} RnrAssets;

/* The caller passes a private copy of the verified USA image. On failure
   neither the image nor the output pointer changes. Free with free(). */
int rnr_assets_load(RnrAssets **out, uint8_t *image, const uint8_t *pack,
                    size_t size, const uint8_t digest[32]);
void rnr_assets_after_decode(const RnrAssets *assets, JSV10_2Machine *m);

#endif
