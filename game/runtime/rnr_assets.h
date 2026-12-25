#ifndef RNR_ASSETS_H
#define RNR_ASSETS_H

#include "v10_2_machine.h"
#include "rnr_content.h"
#include "rnr_roster_limits.h"

#define RNR_PACK_LIMIT (2u * 1024u * 1024u)
#define RNR_PORTRAIT_FIRST 0x3fu
#define RNR_PORTRAIT_LAST 0x5bu
#define RNR_CUSTOM_HEADER 2110u
/* Kind 6 byte 25. Old packs have zero in the ability field. */
#define RNR_ROLE_MASK 15u
enum { RNR_PIT_CREW = 1, RNR_RESERVE = 2 };
static inline unsigned rnr_driver_ability(const uint8_t *driver) {
    return (driver[25] & 127u) >> 4;
}

/* Owned by the frontend, separate from the serialized machine. */
typedef struct RnrAssets {
    uint8_t digest[32];
    char id[65];
    /* Keep the original native ABI. Extra circuits live in the browser. */
#ifdef RNR_LIBRARY
    uint8_t laps[RNR_COURSE_SLOTS];
    uint8_t replaces_media; /* May change artwork or sound loaded before Start. */
#else
    uint8_t laps[RNR_STOCK_LAST+1];
#endif
    const uint8_t *gameplay; /* Optional validated settings in the owned pack. */
    /* Kind 6. Name[15], home[10], role/ability/HD flags, four bonuses,
       2 KiB tiles, 32 palette bytes, optional BRR name call and HD layer. */
    const uint8_t *custom[RNR_CUSTOM_LIMIT];
    uint16_t voice_size[RNR_CUSTOM_LIMIT];
    unsigned custom_count;
    const uint8_t *resource[RNR_PORTRAIT_LAST+1u];
    uint32_t source[RNR_PORTRAIT_LAST+1u];
} RnrAssets;

/* The caller passes a private copy of the verified USA image. On failure
   neither the image nor the output pointer changes. Free with free(). */
int rnr_assets_load(RnrAssets **out, uint8_t *image, const uint8_t *pack,
                    size_t size, const uint8_t digest[32]);
void rnr_assets_after_decode(const RnrAssets *assets, JSV10_2Machine *m);

#endif
