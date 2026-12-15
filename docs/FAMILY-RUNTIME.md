# Family browser runtime

See [Family hosting](FAMILY-HOSTING.md) for setup, local testing and invitations. The family build runs a complete simulation per device. A device with several local seats runs one simulation and draws several cameras.

## Build and first run

`python scripts/web.py family` builds only the Emscripten `rnr_family` target. Its two files are `.local/family/rnr.js` and `.local/family/rnr.wasm`. Building this target requires no game data. It leaves the embedded launcher, its title snapshot and the existing browser build alone.

Each participating browser stores a verified private `.rnrlib` library. The importer accepts the library directly or converts a verified USA copy once. It migrates existing local copies in a single IndexedDB transaction after verifying their checksums. The worker stages the library for `_rnr_boot_from_bytes`, which rejects full cartridge images. The core checks the library SHA-256 again, makes its own mutable copy and releases the staging allocation to the caller. [Phase 4](ROM-AUDIT.md) documents the data layout, track checks and separate audit target.

When a browser first sees a new build it runs a stock four-driver race from power-on. The worker plays through the menus and grid, then measures 72 rendered ticks and 72 replay ticks in 18 groups. Each group restores the same starting point, repeats four frames and compares stereo audio bytes and ending state. A successful test requires all three timing thresholds.

| Measure | Percentile | Limit |
| --- | --- | --- |
| Normal tick including capture | 95th | 10 ms |
| Replay tick including capture | 95th | 5 ms |
| Restore and replay four ticks | 90th | 22 ms |

A slow result retries the timed part once. A mismatch in audio or game state fails immediately. These thresholds leave time for the user interface and cameras on a normal 16.64 ms tick. They measure local simulation only. Browser compositing, handheld thermal throttling, physical controllers, sound playback and network conditions need separate tests.

### Fast startup with custom rules

During first-run qualification the worker captures the first interactive title frame before any controller input. It keeps the capture only after the performance test passes. On later launches it can reuse that title across rule changes, custom drivers, fleets and championships. The verified game library is still required.

The device stores one AES-GCM encrypted title in `rnr-family-resume`, separate from creator checkpoints. Authentication binds it to the family engine digest, library digest and title format. The local embedded build has its own private title. No title bytes travel through invitations, backup files or multiplayer messages. Removing the game clears the cache.

Storage is optional. A cache miss rebuilds the title from this device's verified library, with the intro graphics skipped until the last frame. A native validation failure falls back to running the intro with the active rules. The original hash checks still apply to career recovery and multiplayer.

## Shared game logic

Both browser targets compile [the session](../game/frontend/web/rnr_session.c) and [the career rules](../game/runtime/rnr_career.c). The session owns the player count, controller routing, native menu turns, late-join shops, payouts, upgrades, division points and winner. It reads the validated rules and roster once per pack. Live play and replay run the same logic.

The browser handles physical input, clock scheduling, WebRTC, storage, sound output and final presentation. The read-only view in `web/new-game.js` converts the native words to display data on demand. Update this adapter and the snapshot version together if the layout changes. The earlier JS implementation lives in `scripts/career-reference.mjs` for tests only.

The [Phase 5 modules](MOTORSPORT.md#runtime-and-save-compatibility) add per-seat designs, pickup abilities and standings. The room fingerprint covers all definitions. The native state includes the optional competition record for rollback, reconnect and resume.

## Rollback

The family build runs one [C timeline](../game/runtime/rnr_timeline.c) per worker. It tracks held buttons and press edges in a 256-tick ring, requests repairs for missing packets, adjusts input delay between one and three ticks and paces peers on asymmetric connections. It predicts continuous racing controls for up to 12 ticks. Menus and purchases wait for actual inputs. Late changes trigger one rewind to the earliest correction and replace pending audio for the replayed ticks.

The [browser adapter](../web/family/timeline.js) validates JSON types and the room generation, then expands each compact packet using the sending channel's seat mask. WebAssembly checks ownership, bounds and consistency before applying any input. The [native host](../game/frontend/web/rnr_rollback.c) advances the game directly. Its zero-pool mode drives a synthetic machine for tests only.

`tick`, `confirmed` and `agreed` are exclusive boundaries. At tick N the machine has processed inputs through N−1. Confirmed inputs are final on this device. The native host compresses them into runs, flushing every 60 ticks and on pause. Each 60-tick state hash needs matching votes from all participating devices, including an observing host. Only the contiguous agreed prefix can become a portable save. The timeline retains up to 64 outstanding votes and stops on overflow. Recovery starts a fresh timeline. The input ring, votes and device-specific delays stay outside the shared state hash.

The native state includes the CPU, scheduler, RAM, PPU registers and video memory, sound processors, extra drivers, input latches, menu banks, bonuses, counters and active pickup feedback. Version 2 adds 352 bytes for career progress, menus, event counters and input gates. The checksum binds these fields to the same machine state. The ring uses 16 history slots and four extra slots for the title, player selection and two recent synchronization points. Each slot in this build is 384,936 bytes, about 7.34 MiB for all 20. Always use the value returned by `_rnr_state_size()`.

| Worker call | Contract |
| --- | --- |
| `_rnr_timeline_open(...)` | Reset the family timeline with the local slot pool, seats, start tick and pacing settings. Returns the address of the status words. |
| `_rnr_timeline_packet()`, `_rnr_timeline_accept(mask)` | Fill one fixed packet and pass the authenticated seat mask separately. |
| `_rnr_timeline_controls()`, `_rnr_timeline_step_frame(tapped)` | Write four held and four tap words. One clock call can correct multiple ticks. Bit zero signals advancement, higher bits count replayed ticks. A negative result indicates failure. |
| `_rnr_timeline_stop()`, `_rnr_timeline_replay(count)` | Discard speculation and flush confirmed runs on pause. Replay a validated run in muted chunks of 1–32 ticks during alignment. |
| `_rnr_state_write(ptr, size)` | Save at a completed tick after audio has been drained. Use an 8-byte aligned WASM allocation and the exact slot size. |
| `_rnr_state_read(ptr, size)` | Restore a local slot. Returns zero for incompatible or damaged data. Pointers are cleared on capture and rebound to the local instance. |
| `_rnr_state_hash() >>> 0` | Check for divergence across the entire session. This check has no authentication role. |
| `_rnr_play_step(a,b,c,d,pa,pb,pc,pd,replay)` | Send four held masks and four press edges for a family tick. Replay skips pixels. Drain audio when the advanced bit is set. |
| `_rnr_play_input(a,b,c,d)`, `_rnr_play_local()` | Accumulate local controller samples, then process one tick with the same native rules. |
| `_rnr_step_replay(p1,p2)` | Low-level machine step for the introduction, qualification and diagnostic tests. |

Phone testing uses one local seat and one camera while all four drivers remain in the simulation. Replay skips drawing but still computes sprite overflow flags. The browser dispatch cache checks the complete CPU context key. Both browser builds combine short bus intervals only between observable events and discards the timing shortcut on frame entry and device accesses.

The [audio replay cache](../game/runtime/rnr_audio.cpp) holds eight frames in about 2.3 MiB of worker memory. Reuse requires a byte-for-byte match of the starting sound state and every synchronization time, read, and write. At the first difference the processor executes the matching prefix from its untouched starting state and continues with the new events. A full match restores the ending sound state and emits the stereo samples once. Long rewinds and full logs fall back to ordinary emulation. The cache, displayed pixels and playback queue stay outside rollback slots and career saves. Use a normal step before presenting native menu pixels after a rewind.

## Race graphics

Phase 3 runs the same camera renderer in the private and family WebAssembly builds. The worker calls `_rnr_camera_begin` once per displayed race frame to prepare the live palette, terrain and car poses. It calls `_rnr_camera_draw` only for the seats on this screen. The return value points to reusable scratch memory described in [rnr_views.h](../game/frontend/web/rnr_views.h). [The browser adapter](../web/race-views.js) copies each camera before drawing the next one. Only those copies cross the worker boundary.

Phase 6B removes the duplicate Classic picture on normal camera ticks. The worker calls `_rnr_native_race(1)` for camera output and `_rnr_native_race(0)` for a Classic-only local picture. The engine checks the active race before each step. Menus keep their normal drawing path. `_rnr_native_frames()` counts live ticks published with the Classic picture deferred, including ticks later read back. Replay ticks skip both pictures.

[The renderer](../game/runtime/v10_2_renderer.c) stores the video registers for each line and a bounded history of writes to tiles, sprites and colors. The split-screen game can update sprite memory in the middle of the frame. Reading `_rnr_pixels()` or saving a machine snapshot reconstructs both halves from the same tick, without replaying inputs or audio. Nonsequential lines, direct tile transfers and a history exceeding 4,096 bytes of writes trigger immediate drawing. Sprite overflow flags are evaluated on status reads, before sprite memory changes and at frame completion. Starting a new tick or restoring a slot discards the previous drawing history. This scratch memory stays outside rollback slots.

Camera smoothing and lighting history are local. They stay out of rollback snapshots, agreement hashes and saves. Replaying inputs requires no camera drawing. The browser applies the requested artwork, lighting and screen filters. Changing graphics quality leaves the shared field of view and simulation alone.

Phase 6C skips the effect address map in Family because this client has no private replacement pack. The worker still sends the finished camera pixels, tile and owner maps, visibility and light commands for HD. This saves two bytes per pixel, or 153,216 bytes per 342 × 224 HD camera per frame, between the worker and the browser on the same device. Network traffic is unchanged. The [graphics checks](GRAPHICS.md) cover the local replacement map, GPU lighting and fallback.

## Resuming a career

For the earlier family builds listed in `canResume` in [storage.js](../web/family/storage.js), each browser replays the original history from the beginning and verifies its old hash before adopting the current build. The two earliest versions use the legacy career hash. Phase 1, Phase 2, the hero display update and Phase 3 use the same native session hash. A mismatch blocks the resume. The earlier stock build cannot supply custom drivers. Old encrypted checkpoints are cache misses. To support another build, compare the complete journal and the original hashes, register the verified build pair and rerun the migration tests.

The portable save contains settings, a validated controller history and an agreed hash. A joining device reconstructs the game by replaying the history. A long career can take time to restore on another device. A live worker can resume from a recent matching point. A repair requested after a disagreement bypasses these shortcuts.

The creator's browser can retain **two encrypted local checkpoints** in the separate `rnr-family-resume` IndexedDB database. Only an agreed boundary with a matching local slot is eligible. The cache uses AES-GCM with a non-exportable browser key. Its authentication data binds the build, rules, seat count, exact input history, tick and agreed hash. On reload, the worker verifies the record before passing it to the native reader, checks the restored game hash and falls back to a full input replay on failure. The cache can be unavailable or evicted without losing a portable save.

Guest sessions do not write these records. The cache never travels in room messages or career exports. Deleting the local game or a saved career clears the disposable cache. Clearing site data can also remove the actual game, careers and device registration. Export a career backup first.

## Reproduce locally

The checks below use a locally verified USA image at `.local/rom/Rock n' Roll Racing (USA).sfc`. The optional private comparison also uses an existing embedded build. The checkpoint check requires Playwright and Chromium discoverable by Node. It intercepts all requests on a disposable origin.

```powershell
python scripts/web.py family
node --test server/family-timeline.test.mjs
node scripts/phase2-parity.mjs
node scripts/phase3-parity.mjs --tracks --timing
python scripts/web.py audit
python -B scripts/rom_audit.py --tracks --compare
node --test scripts/library-frontend.test.mjs
node --test scripts/rollback-qualification.test.mjs
node scripts/rollback-bench.mjs
node scripts/rollback-bench.mjs --compare-private
node scripts/phase1-parity.mjs
node scripts/phase1-offline.mjs
node scripts/family-simulation-test.mjs
node scripts/family-simulation-test.mjs --single-view
node --test scripts/rollback-checkpoint.test.mjs
python scripts/dev.py test
```

Use `--single-view` for phone performance checks. One worker prepares a single widescreen HD camera and stereo audio while the second worker supplies the other three drivers. The simulated link delays, duplicates and drops packets. After a pause, the local seat changes from player one to player three. The reported correction time includes both replay and preparation of the next visible frame. The two workers share the test machine, and this check excludes physical playback, browser compositing and Internet latency.

For a Phase 6B comparison, keep the previous family and local `rnr.js` and `rnr.wasm` pairs privately in `.cache/phase6b/base/family` and `.cache/phase6b/base/build` before rebuilding. Use `--reference DIR` for another baseline. Build both targets and run the following checks.

```powershell
python -B scripts/deferred_check.py
python -B scripts/web.py family
python -B scripts/web.py build
node scripts/phase6-parity.mjs --frames 480
node scripts/phase6-parity.mjs --local --frames 480
node scripts/phase6-parity.mjs --local --seats 3 --frames 480
```

The synthetic scanline test needs Emscripten and Node only. The game comparison drives the menus, switches rendering paths, rewinds eight ticks, pauses and forces a finish. It compares the camera output, Classic pixels, stereo samples and saved state. Family hashes must match exactly. For the older local scheduler the comparison excludes four sound synchronization diagnostics and the two checksums containing them. Solo play also restores the original quicksave with both checksums intact. Timings include simulation and camera preparation for the local seats or one online seat. They exclude network latency and browser display time.

The Phase 3 comparison checks camera pixels, HUD values, sprites and HD maps against the earlier JavaScript renderer on a four-driver race. It exercises different seat selections, picture settings, resets and repeated draws while checking that the simulation hash stays unchanged. With `--tracks` it also checks all 36 starting grids across six planets. The optional timing run measures the worker's preparation of three and four widescreen HD cameras. Use [the Chrome check](GRAPHICS.md) to measure displayed frames.

The Phase 2 comparison runs the compiled controller and the test-only JS reference in `scripts/timeline-reference.mjs` with identical clocks and packet deliveries. It checks correction depth, confirmed inputs, outbound packets and agreement under jitter, loss and reordering. This test needs no game image. The family simulation test then exercises the live native host, including a pause, a cold replay and new seat assignments.

The Phase 1 comparison checks stock three-seat and edited four-seat careers against recordings of the earlier JS implementation. It controls the first finishing order to exercise payouts, then buys an upgrade and starts the next race. Separate branches set the last race and qualification target to test a division advance, a custom champion and rewinding both outcomes. The offline check needs the embedded build and its cached title. It exercises a legacy save with an open shop, restores a new quicksave in a fresh module and checks held buttons and corrupt inputs.

The benchmark creates two modules at different heap offsets, compares state bytes, invalidates predictions and corrects them at depths of 2–12 ticks for two, three and four seats. The optional comparison additionally checks every tested four-player picture, audio chunk and WRAM byte against the private build. The changed-input test renders different predictions for remote seats, then checks every corrected stereo sample and each group's final state against a clean run. Its timings include the cost of recalculating changed audio. The initial speed check repeats identical inputs, so it can be faster. Keep snapshots, cache records, private game data and generated binaries out of version control.

For a cross-browser comparison, set `RNR_RACE_PROBE=1` and run the checkpoint test twice. Run once in Chromium and again with `RNR_WEBKIT` set to the path of Playwright's WebKit executable. Compare the printed digests of 90 state checks and 5,400 frames of stereo PCM, plus the final race hash after rewinding 12 frames. Desktop WebKit provides a second JavaScript engine for testing. Physical phones still need their own performance and controller tests.
