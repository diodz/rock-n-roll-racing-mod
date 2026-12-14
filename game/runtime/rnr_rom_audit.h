#ifndef RNR_ROM_AUDIT_H
#define RNR_ROM_AUDIT_H
#include "rnr_library.h"

/* Measurement only. No trace storage, calls or additional bus accesses in
   normal builds. Flags are shared with scripts/rom-audit.mjs. */
#ifdef RNR_ROM_AUDIT
#include "v10_2_machine.h"

enum {
    RNR_FETCH = 1, RNR_DATA = 2, RNR_DMA = 4, RNR_SYSTEM = 8,
    RNR_DIRECT = 16, RNR_CAMERA = 32, RNR_COURSE = 64
    /* 128 is reserved for the JS importer probe. */
};

void rnr_rom_mark(unsigned kind, unsigned offset, unsigned size);
void rnr_rom_reader(unsigned offset, uint32_t pc);
void rnr_track_checkpoint(const JSV10_2Machine *m);

static inline const uint8_t *rnr_rom_span(const uint8_t *rom, unsigned offset,
                                          unsigned count, unsigned kind) {
    rnr_rom_mark(kind, offset, count);
    return rom + offset;
}

static inline void rnr_bus_mark(unsigned kind, uint32_t address) {
    uint32_t offset;
    if (js_v10_2_lorom_offset(address, &offset)) rnr_rom_mark(kind, offset, 1);
}

static inline int rnr_bus_read(unsigned kind, JSV10_2Machine *m, uint32_t address,
                                uint8_t *value, JSV10_2Stop *stop) {
    int ok = js_v10_2_read8(m, address, value, stop);
    uint32_t offset;
    if (ok && js_v10_2_lorom_offset(address, &offset)) {
        rnr_rom_mark(kind, offset, 1);
        if (kind == RNR_DATA && m->timing.plan)
            rnr_rom_reader(offset, m->timing.plan->address);
    }
    return ok;
}
#define RNR_SPAN(rom, offset, size, kind) rnr_rom_span(rom, offset, size, kind)
#define RNR_BYTE(rom, offset, kind) (*rnr_rom_span(rom, offset, 1, kind))
#define RNR_BUS_READ(kind, ...) rnr_bus_read(kind, __VA_ARGS__)
#define RNR_DMA_READ(address) rnr_bus_mark(RNR_DMA, address)
#else
#ifdef RNR_LIBRARY
#define RNR_SPAN(rom, offset, size, kind) RNR_TABLE(rom, offset)
#define RNR_BYTE(rom, offset, kind) rnr_library_byte(rom, offset)
#else
#define RNR_SPAN(rom, offset, size, kind) ((rom) + (offset))
#define RNR_BYTE(rom, offset, kind) ((rom)[offset])
#endif
#define RNR_BUS_READ(kind, ...) js_v10_2_read8(__VA_ARGS__)
#define RNR_DMA_READ(address) ((void)0)
#endif
#endif
