# Phase 4 · Browser game library and course verification

Both browser builds run from compiled S-CPU instructions and a verified private resource library. The local build embeds the library. The family build accepts the same format on each device. The Windows launcher and the offline audit target still read the verified USA cartridge.

## Browser library

The first local build runs the [Python importer](../scripts/assetlib/library.py). The [browser importer](../web/library.js) produces identical bytes. The importers verify the full source SHA-256 before conversion. A device can also import a verified library directly. Keep the library private. It contains original sound programs, samples, graphics, track data and gameplay tables.

- The `RNRLIB01` header has an eight-byte magic value, a little-endian 32-bit section count, then one pair of little-endian 32-bit values per section giving its logical address and length. The 133 payloads follow in directory order. Vehicle frames, compressed graphics with their 187-entry directory, and audio come first. Smaller ranges hold tables, text, templates, vectors and compatibility data.
- The library contains 979,646 payload bytes and 1,076 directory bytes. The 57,192 mapped CPU instruction bytes, five bytes of the alternate marker handler and 11,733 padding bytes consume no payload space. The [C loader](../game/runtime/rnr_library.c) translates reads directly to section offsets. It never reconstructs a contiguous cartridge. The menu and editor adapters use a sparse data view with audio and instruction locations left empty.
- The browser [machine](../game/runtime/v10_2_machine.c) reads instruction values from its existing compiled timing plans. Fetches still advance the scheduler and drive the open bus, including the deferred byte of a long call. Data and interrupt reads that alias an instruction consult the same plans. The separate audit build performs the original live instruction comparisons.
- The first build creates `.local/build/game.rnrlib`. Rebuild without the dump by retaining that library. An existing source always undergoes full validation. The family target needs neither file at compile time. Only run `python scripts/browser_library.py` to regenerate the public layout and SHA-256 pins after an intentional format change. Its private output stays under `.local/`.
- The family site converts a verified legacy IndexedDB record in place. It rechecks the record inside the replacement transaction, so a concurrent removal wins. Private downloads can use either the old source or the library directly. See [family hosting](FAMILY-HOSTING.md#optional-automatic-first-load). The family release checks scan both the binary and initialized memory for the private library.

## Reproduce the audit

Run from the repository root with the [browser toolchain](DEVELOPMENT.md) and a verified, headerless copy in the usual local import location. No server, credentials or extracted library are needed.

```powershell
python scripts/web.py family
python scripts/web.py audit
python -B scripts/rom_audit.py --tracks --compare
python -B -m unittest discover -s scripts/assetlib -t scripts
```

The family command supplies the production WebAssembly target. The audit command uses a separate CMake directory and writes only to `.local/rom-audit/`. The reference uses the original image and the family target receives its corresponding private library. After changing engine source, rebuild both targets. Family deployment preflight rejects the diagnostic exports. The track checks use Pillow and Node.js.

The third command writes `.local/rom-audit/report.json` once the checks succeed. It scans the current cartridge against the production instruction manifest and the [asset catalog](../scripts/assetlib/catalog.py), avoiding stale indexes. It leaves `.local/assets`, overrides and saves untouched. The trace contains offset masks and instruction addresses. No game bytes, frames, audio, saves or invitations go into the report.

- The default run checks the editor defaults, title, menus, first starting grid, 600 driving ticks with four cameras, showroom previews, and a Family night grid with two extra driver profiles.
- `--tracks` adds a repeatable visit to every starting grid using an in-memory checkpoint immediately before the last car confirmation. Each course gets 256 further driving ticks and a 16-tick rewind and replay. Schedule lookups in the harness are excluded. A separate two-player run compares independently decoded maps with fresh engine data. The extra run is excluded from the read counts and simulation timings.
- `--compare` repeats the simulation on the ordinary family engine. It requires equal checkpoint hashes and matching digests for the audio, camera pixels and HD buffers produced by these scenarios. It does not measure speed. Instrumentation adds overhead.

## Results with all track checks enabled

The cartridge reference and library engine each completed 32,962 updates. All 78 checkpoints and the audio and picture comparisons matched. Both engines drove and rewound on every course across six planets.

| Physical offsets | Touched | Unobserved | Total |
|---|---:|---:|---:|
| Entire image | 755,957 | 292,619 | 1,048,576 |
| Unresolved in the asset library | 21,231 | 22,935 | 44,166 |
| Explained by seven direct source references | 92 | 77 | 169 |
| Additional track templates and graphics tables | 18,505 | 84 | 18,589 |
| Still unresolved after both passes | 2,634 | 22,774 | 25,408 |

The audit adds an overlay in [dependencies.py](../scripts/assetlib/dependencies.py). The existing library still reports 44,166 unresolved bytes. Keeping that catalog stable preserves its original range files and checksums. The seven references cover two extra paint slots, two 32-entry camera tables, six rival offsets, 84 bytes of prize amounts, an eight-byte course descriptor and five bytes of alternate course code. Some entries are established by the bounds of the source loops even when a run skips them.

**Unobserved bytes may still be required.** The run omits full seasons, many opponent and vehicle combinations, most music, end sequences and some editor artwork and pack paths. A full game read to validate, hash, transport or copy the image is tracked separately in the source inventory below. Counting that as gameplay would trivially mark all 1 MiB. The audit measures reads and requested spans, including `memcmp` arguments and dealership frame slices. It excludes writes made by mod packs.

### Reading the report

The `observed` and `stages` sections count distinct physical offsets. Each offset holds a set of consumer flags. A byte read several times, through multiple addresses or by multiple systems counts once in the union. The per-consumer and per-stage counts can overlap.

The `unresolved` and `remaining` sections group hits by their **original catalog region**. Within each region, `observedIntervals` gives exact start-inclusive, end-exclusive physical ranges, and `firstDataReaders` maps a six-digit CPU instruction address to the number of distinct bytes it read first. A first reader depends on scenario order. It does not measure frequency or exclusive ownership. The report retains the parent region's original length after subtracting identified bytes.

| Consumer | Source and scope |
|---|---|
| Instruction | The offline reference checks generated S-CPU plans against the live bus. The [machine](../game/runtime/v10_2_machine.c) includes the deferred fourth byte of a long call. The manifest spans 57,192 distinct offsets, of which this run fetched 36,870 as instructions. |
| CPU data, DMA, system | Timed data and pointer reads, DMA and HDMA transfers, reset peeks and interrupt reads. Addresses are mapped through the same LoROM mapping as the engine. Interrupt dummy reads may overlap instructions. |
| Gameplay and course | Direct reads by the mod, roster, gameplay and pack code. The [course hook](../game/runtime/rnr_course.h) checks the alternate marker and executes five timed reads outside the generated plan. |
| Camera | The [web frontend](../game/frontend/web/rnr_web.c) compares vehicle pose rows to video memory and reads heading offsets and stock armor. |
| Browser | The [harness](../scripts/rom-audit.mjs) observes the real editor defaults, showroom, menu sprites, all dealer model and paint combinations and a modded bonus comparison. This includes deliberate preview probes, not a full browser session. Editor text decoded through DataView remains a separate dependency. |

## Independent course decoding

The [map decoder](../scripts/assetlib/track_maps.py) reads the private resource directory and course templates. It can construct both layers and the starting grid without running the game. The [asset extractor](../scripts/assetlib/tracks.py) now uses this path for every map. When the private web build is available its captures provide a cross-check. The decoder has no access to the captured maps.

1. Decode the original 8 × 8 cells, each 16 bytes long. The [foreground pass](../scripts/assetlib/track_foreground.py) projects roads, grades, bends and crossings, stamps details, and fixes two kinds of course markers. The [background pass](../scripts/assetlib/track_background.py) builds columns, elevation bands and effect stamps from the same cells before physics normalization.
2. Use the track number to seed the [scenery pass](../scripts/assetlib/track_scenery.py). Each planet has its own ordered rules for clearances, mirrored placements, stacks and gap fills. A 115th scratch row participates in these operations. The renderer sees the first 114 rows, each containing 96 references to 32 × 8 pixel strips.
3. Reproduce the two-player campaign fixture at difficulty index 2. The pickup seed starts from the fixed menu timing. Course selection changes its first byte and the final scenery handler changes two more bytes. The [graphics decoder](../scripts/assetlib/track_graphics.py) places two-tile objects by cloning strips, cycles the palette and builds the minimap including the NHO snow overlay. Changing the menu timing or difficulty can change the pickup positions.
4. The [verification harness](../scripts/assetlib/track_audit.py) checks all 1,235 bytes the engine loads for each layout, both pre-pickup layers, all 64 normalized cells, both final layers, live strip copies, terrain and decal tiles, palette, HUD patterns and minimap. The last byte of each 1,236-byte record is retained for round trips. Its purpose is unknown.
5. The [grid capture](../scripts/assetlib/track-snapshots.mjs) hashes 60 windows per map using the WebAssembly [terrain renderer](../game/frontend/web/rnr_raster.c). It visits 256 × 224 windows from left to right, then top to bottom. Only the first 16 rows of the last band are inside the map. Python composes the full 3072 × 912 image independently and compares the RGBA digest in the same order. A second comparison uses the JavaScript reference camera at the center. Simulation hashes must remain unchanged by the terrain draws.

All 36 distinct layouts across six planets matched, covering 2,304 cells, 48 standard and 39 alternate marker repairs, 505 pickup pairs, 621 cloned strips and 100,859,904 terrain pixels. The local report records per-track digests and counts under `trackVerification.results`. Grid images cover a fixed start state after 32 active ticks. The additional driving probes cover a short race segment. They do not establish parity for every collision, opponent decision or complete championship.

| Planet | Course IDs | Standard markers | Alternate markers | Pickup pairs | Cloned strips | Terrain pixels |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Chem VI | 1–4 | 2 | 0 | 60 | 75 | 11,206,656 |
| Drakonis | 5–9 | 5 | 7 | 75 | 86 | 14,008,320 |
| Bogmire | 10–15 | 13 | 11 | 90 | 115 | 16,809,984 |
| New Mojave | 16–22 | 10 | 9 | 105 | 131 | 19,611,648 |
| NHO | 23–29 | 12 | 7 | 105 | 129 | 19,611,648 |
| Inferno | 30–36 | 6 | 5 | 70 | 85 | 19,611,648 |
| **All courses** | **1–36** | **48** | **39** | **505** | **621** | **100,859,904** |

### Runtime course checks

The [C decoder](../game/runtime/rnr_track.c) rebuilds both 115-row planes from the original cells before normalization. It uses the same private tables as the independent Python implementation. The generated builder still runs to maintain bus timing, interrupts and scratch state. At the handoff the engine compares both planes and the final scenery handler before applying the native result. A mismatch retains the timed result and fails the audit. All 36 handoffs matched.

The pickup predictor uses the live difficulty and random seed. It verifies the timed placement, including the strip index and allocated clones. Predictions and counters stay out of saved state. A restore inside placement can skip this diagnostic without changing the simulation. The full verification run requires one successful map and pickup comparison per grid, with no skipped checks. The report stores totals under `run.libraryGrids`.

### Effect on the dependency audit

The track comparison accounts for all offsets previously flagged by these [production instruction](../game/docs/V10.2-SCPU-PRODUCTION-MANIFEST.csv) addresses.

| Destination | First data readers in bank 92 | Previously pending bytes |
|---|---|---:|
| Background at WRAM 7F:0000 | 8F4A, 8DB8, A465, A499 | 9,018 |
| Foreground at WRAM 7E:3500 | 8E9D, 8CD5, 8D7F | 3,176 |

The decoder reads 17,016 distinct bank 92 template and dispatch bytes, including those 12,194 candidates. Eight bytes of the alternate marker descriptor were already counted. Six additional graphics tables account for 1,581 bytes, including unused slots and animation frames within known table bounds. The report applies these ranges only after all 36 comparisons pass. A run without `--tracks` retains the seven original references alone. Zero remaining `trackReaderCandidates` means all offsets in those specific reader groups were accounted for. Unclassified ranges still have a place in the library. Their exact purpose remains open. The reference reads instructions from the original image.

## Saves and overrides

The core owns a mutable copy of the verified data. Packs can change frame payloads, voices, prices and gameplay tables. The gameplay editor reads the stock defaults separately. The full save identity still includes the original revision and pack digest. Rollback restores the live store pointer and retains the original logical bus size for compatibility. The library and decoder scratch data stay outside the save and rollback formats.

To check migration, run `node --test scripts/rollback-checkpoint.test.mjs` in the browser test environment. The test checks eight historical engine releases, a custom roster, backup and restore, and hash rejection. The browser worker accepts only the new library on the production path. The local launcher test blocks both cartridge and library file access after the build.

The reference audit covers the original 36 courses. Run the [bonus course checks](COURSES.md#verification) separately for authored tracks.
