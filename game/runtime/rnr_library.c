#include "rnr_library.h"
#ifndef RNR_NATIVE_ONLY
#include "js_v10_2_timing.h"
#endif
#include <string.h>

/* This layout is immutable across games. Only offsets, never pointers or
   mutable game data, are cached outside the owning machine. */
typedef struct {
    unsigned start, end, payload;
} Section;

enum { FRAMES, GRAPHICS, AUDIO, TABLES };
static Section index_entries[256];
static unsigned entries;

static unsigned read32(const uint8_t *p) {
    return p[0] | (unsigned)p[1] << 8 | (unsigned)p[2] << 16 | (unsigned)p[3] << 24;
}

/* Called only after the pinned SHA-256 matches, including the directory. */
int rnr_library_init(const uint8_t *store) {
    if (!store || memcmp(store, "RNRLIB01", 8)) return 0;
    unsigned n = read32(store + 8);
    if (n <= TABLES || n > sizeof index_entries / sizeof index_entries[0]) return 0;
    unsigned payload = 12 + 8*n;
    for (unsigned i = 0; i < n; ++i) {
        const uint8_t *row = store + 12 + 8*i;
        unsigned start = read32(row), size = read32(row + 4);
        if (!size || start >= 0x100000 || size > 0x100000 - start ||
            size > RNR_LIBRARY_SIZE - payload ||
            (i > TABLES && start < index_entries[i-1].end)) return 0;
        index_entries[i] = (Section){start, start + size, payload};
        payload += size;
    }
    if (payload != RNR_LIBRARY_SIZE) return 0;
    entries = n;
    return 1;
}

/* Frequent sequential graphics, frame and sound reads take one translation.
   The smaller mixed banks are sorted by logical address. Offset zero is the
   header, never a valid payload. */
unsigned rnr_library_at(unsigned offset) {
    unsigned lo = TABLES, hi = entries;
    for (unsigned i = 0; i < TABLES; ++i) {
        const Section *s = &index_entries[i];
        if (offset >= s->start && offset < s->end) return s->payload + offset - s->start;
    }
    while (lo < hi) {
        unsigned mid = lo + (hi - lo)/2;
        const Section *s = &index_entries[mid];
        if (offset < s->start) hi = mid;
        else if (offset >= s->end) lo = mid + 1;
        else return s->payload + offset - s->start;
    }
    return 0;
}

#ifndef RNR_NATIVE_ONLY
/* Interrupt dummy reads and a few data lookups can alias instruction
   operands. Consult the existing compiled timing records for those bytes.
   An instruction can begin at most three bytes before the requested byte.
   Bank 00 is also mirrored in 80. Gaps and padding read as zero. */
static uint8_t alias_byte(unsigned offset) {
    static const uint8_t alternate[] = {0xa9, 2, 0, 0x80, 3};
    if (offset >= 0x9224c && offset < 0x92251) return alternate[offset - 0x9224c];
    unsigned bank = offset >> 15, low = offset & 0x7fff;
    for (unsigned alias = 0; alias <= (bank == 0); ++alias) {
        unsigned address = ((alias ? 0 : 0x80 | bank) << 16) | 0x8000 | low;
        for (unsigned i = 0; i < 4 && i <= low; ++i) {
            for (unsigned mode = 0; mode < 8; ++mode) {
                const JSV10_2TimingPlan *p = js_v10_2_timing_plan(((address - i) << 3) | mode);
                if (p && i < p->length) return p->bytes[i];
            }
        }
    }
    return 0;
}

#endif

uint8_t rnr_library_byte(const uint8_t *store, unsigned offset) {
    unsigned pos = rnr_library_at(offset);
#ifdef RNR_NATIVE_ONLY
    /* Match the sparse library view and map builder for all data gaps. */
    return pos ? store[pos] : 0;
#else
    return pos ? store[pos] : alias_byte(offset);
#endif
}

/* The hand-written map builders consume only data. Never populate holes
   with executable bytes, even when copying an entire template bank. */
void rnr_library_copy(const uint8_t *store, unsigned offset, uint8_t *out, unsigned length) {
    memset(out, 0, length);
    for (unsigned i = 0; i < entries; ++i) {
        const Section *s = &index_entries[i];
        unsigned a = offset > s->start ? offset : s->start;
        unsigned b = offset + length < s->end ? offset + length : s->end;
        if (a < b) memcpy(out + (a - offset), store + s->payload + (a - s->start), b - a);
    }
}
