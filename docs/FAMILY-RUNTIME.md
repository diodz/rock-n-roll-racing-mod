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

## Phase 6D audio and rollback

The [audio replay cache](../game/runtime/rnr_audio.cpp) covers all 12 possible rollback ticks. Adjacent frames share a sound state at each boundary. Thirteen slots plus scratch space fit under 2,200 KiB. If a new sequence would overwrite a different ending state, the preceding frame becomes invalid. Reuse requires a matching sequence, byte-identical starting sound state and matching synchronization times, reads and writes. At the first difference the processor executes the matching prefix from its untouched starting state and continues with the new events. A full match restores the ending sound state and emits the stereo samples once. Long rewinds and full logs fall back to ordinary emulation. The cache, displayed pixels and playback queue stay outside rollback slots and career saves. Use a normal step before presenting native menu pixels after a rewind.

The native timeline reuses the checkpoint checksum for the vote every 60 ticks. On rewind it compares each tick of stereo audio against the last version sent, including earlier corrections. It groups changed ticks into one transfer, with a separate fallback for oversized frames. The worker sends samples directly to the audio worklet when the browser supports transferable ports and through the page otherwise. The worklet updates only samples still waiting to play. Pause and resume start a new audio connection and discard stale messages.

Auto gas travels in bit `0x0008` of each seat's held input. Only the twelve physical buttons can generate taps. The simulation resolves the throttle after combining holds and taps on each racing tick, including during prediction and replay. Old journals contain no preference bit and replay as manual inputs. The device remembers the preference separately from the shared rules.

## Race graphics

Phase 3 runs the same camera renderer in the private and family WebAssembly builds. The worker calls `_rnr_camera_begin` once per displayed race frame to prepare the live palette, terrain and car poses. It calls `_rnr_camera_draw` only for the seats on this screen. The return value points to reusable scratch memory described in [rnr_views.h](../game/frontend/web/rnr_views.h). [The browser adapter](../web/race-views.js) copies each camera before drawing the next one. Only those copies cross the worker boundary.

Phase 6B removes the duplicate Classic picture on normal camera ticks. The worker calls `_rnr_native_race(1)` for camera output and `_rnr_native_race(0)` for a Classic-only local picture. The engine checks the active race before each step. Menus keep their normal drawing path. `_rnr_native_frames()` counts live ticks published with the Classic picture deferred, including ticks later read back. Replay ticks skip both pictures.

[The renderer](../game/runtime/v10_2_renderer.c) stores the video registers for each line and a bounded history of writes to tiles, sprites and colors. The split-screen game can update sprite memory in the middle of the frame. Reading `_rnr_pixels()` or saving a machine snapshot reconstructs both halves from the same tick, without replaying inputs or audio. Nonsequential lines, direct tile transfers and a history exceeding 4,096 bytes of writes trigger immediate drawing. Sprite overflow flags are evaluated on status reads, before sprite memory changes and at frame completion. Starting a new tick or restoring a slot discards the previous drawing history. This scratch memory stays outside rollback slots.

Camera smoothing and lighting history are local. They stay out of rollback snapshots, agreement hashes and saves. Replaying inputs requires no camera drawing. The browser applies the requested artwork, lighting and screen filters. Changing graphics quality leaves the shared field of view and simulation alone.

Phase 6C removed the effect address map from Family because this client has no private replacement pack. The local build retains the full map for replacement art. The [graphics checks](GRAPHICS.md) cover both paths, GPU lighting and fallback.

## Phase 6E phone performance and idle power

Family HD cameras now send the final pixels, one 16-bit map and light commands. Each map entry identifies the visible tile and flips or the car that won the pixel. The renderer has already resolved palette and priority. This removes the separate owner and visibility buffers and saves a further 77,632 bytes per 342 × 224 camera per displayed frame. The transfer stays on the same device. Room traffic is unchanged.

On touch devices with a shorter screen dimension of at most 600 CSS pixels, automatic performance and automatic resolution together limit races to 2× with low effects. Disabled effects stay off. The limit leaves menus, manual settings, the field of view and the simulation rate alone. Hidden or idle pages stop scheduling unnecessary display callbacks and controller polls. An idle audio context suspends after 750 ms. A hidden local game resumes from the same tick. In an online race the room coordinates the pause.

`node scripts/mobile-bench.mjs --rounds 6` runs four drivers with a single HD camera. It checks output signatures across six 600-tick rounds and reports CPU time, camera traffic and missed budgets. Use `--reference DIR` with a previous Family build. On the connected Android phone the final run held 60.09 Hz, with 11 over-budget ticks compared with 20 in the earlier build. Average camera preparation fell from 1.99 to 1.75 ms. Both runs had matching state, audio and camera signatures. This short test runs WebAssembly in Node and excludes browser compositing, networking and battery consumption.

## Phase 7 native menu state and polling

Both browser builds now use [the native session](../game/frontend/web/rnr_session.c) for player and vehicle selection, globe motion, podium identities, fourth-place eligibility and progress markers. The browser reads a 178-byte menu view, valid until the next projection, and uses it to match the HD artwork. [The native pixel pass](../game/frontend/web/rnr_menu_pixels.h) converts the Classic picture and draws the four player-count choices into a separate buffer. Reading a view or repainting leaves saved state and the original frame intact. The old offline importer still accepts its 82-byte menu record.

[The scheduler](../game/runtime/v10_2_machine.c) batches recognized polling loops and short race sound queue paths within the time remaining before the next hardware event. It preserves the original cycle accounting, bus state and instruction history. Intervening events, real sound port accesses and unrecognized states use the ordinary timing path. The engine still uses compatible machine timing and a private game library. JavaScript handles input devices, browser storage, network transport and final presentation.

Before rebuilding, keep the previous `rnr.js` and `rnr.wasm` pairs under `.cache/phase7/base/family` and `.cache/phase7/base/build`. The two `wait-parity.mjs` commands in [Reproduce locally](#reproduce-locally) compare every saved state and stereo block over 5,300 ticks per build, sample 101 Classic frames and cross-load three checkpoints. The reference files stay local.

## Phase 8A vehicle movement

The [vehicle model](../game/runtime/rnr_vehicle.c) implements steering, grip, acceleration, braking, drag, slope response, boost, speed limits, position updates and return-to-track movement in fixed-point C. The Family release and two private diagnostic builds use this model.

- `.local/family` **controls the cars**. The [handoff code](../game/frontend/web/rnr_physics_check.c) supplies steering, speed limits, handling and displacement before the game stores the results. The position step reads the latest velocity so impacts between steps survive. Both the world and follow camera consume the resulting displacement.
- `.local/physics` observes the original instruction-driven simulation. It predicts each operation from the car's starting state and checks the resulting fields without changing them.
- `.local/physics-native` enables the same controls as Family. It compares native decisions with the displaced values and supports one-shot test inputs. Comparison results never select which model to run.

The [scheduler](../game/runtime/v10_2_machine.c) batches five instructions per eligible displacement shift when no hardware event can intervene. The new path still runs much of the older arithmetic for timing and comparison. This is a correctness experiment. It makes no performance guarantee.

## Phase 8B contacts

Family covers three kinds of contact. The [contact code](../game/frontend/web/rnr_contact.c) supplies branch decisions and values at the instructions that consume them. The observer checks those same decisions without writing to the game.

- [Car collisions](../game/runtime/rnr_pair.c) use whole pixels, relative height, remaining laps, health and cooldown. The model determines which driver is protected, exchanges velocity on each axis using both car masses, and selects damage severity or a heading change. The next pair sees the cooldown immediately. A separate prediction checks the final health, headings, velocities and timers of both cars after separation.
- [Road contact](../game/runtime/rnr_wall.c) covers straights, crossings, junctions, bends, clearance above a wall and falls. The model uses the direction of travel for the rebound and the car's heading for rotation. The installed game library supplies the orientation and reflection tables.
- [Landing](../game/runtime/rnr_vehicle.c) uses the change in vertical speed and the previous road tile. A hard landing bounces the car and reduces each horizontal component by adding a half and a quarter of its value, rounding down separately.

In the Family release, the existing instruction stream still supplies timing, fixed separation steps, individual damage stores, wreck cleanup and sound events. A collision can occur between steering and position integration. Each decision reads the current checkpoint data at the point of use, so rewinding across an impact requires no extra saved state.

All persistent inputs come from the existing checkpoint. No diagnostic counters, pending calculations or test input flags enter a save. A restore clears pending test inputs. The Family release omits diagnostics and test overrides. The Family preflight rejects both diagnostic loaders. The separate embedded launcher retains the earlier movement path.

## Phase 8C terrain and jumps

In Family and `.local/physics-native`, [the elevation handoff](../game/frontend/web/rnr_elevation.c) supplies the road and flight results to the simulation. The read-only build checks those results independently.

- [Terrain](../game/runtime/rnr_terrain.c) projects world coordinates onto the two road axes and samples the live course grid for cars and track objects. Each straight has six segments. The model interpolates the floor and projects the car's horizontal movement onto the slope, rounding each component separately. If the row or column falls outside the course, the model preserves the same partial coordinate updates as the reference.
- [Air motion](../game/runtime/rnr_air.c) decides when a car loses contact, chooses its launch height, integrates the fractional and whole height, and applies gravity. The 8B landing decision sees the new speed before the final clamp. Every step reads current machine state, including after a rollback into a jump.
- Both native builds batch four instructions per eligible vertical shift. The scheduler checks the time to the next hardware event first. Most of the timed instruction stream still runs, so this phase does not establish a speed improvement.

## Phase 8D opponent driving and targeting

In Family and `.local/physics-native` the C models control the following decisions. The read-only build checks these decisions against the original game. The embedded launcher retains its existing opponent logic.

- [Navigation](../game/runtime/rnr_navigation.c) chooses the heading from the live course exits, respects delays and holds the approach direction across a crossing. After the road sample, it updates the previous, current and next cells. P3 and P4 keep their route history when a human takes over. Only computer-controlled cars receive automatic steering, pedals, target selection and boost decisions.
- [Driving](../game/runtime/rnr_bot.c) sets the corner speed limit, applies throttle or brakes, handles the wait and recovery when moving backwards, and steers toward the lane or the next bend. At a junction it checks the intended exit.
- [Targeting](../game/runtime/rnr_rival.c) checks other cars in the original order using their health, remaining laps, direction, lane, distance and cooldown. Boost decisions check the current tile and two cells ahead. The [handoff](../game/frontend/web/rnr_rival_check.c) reads each random draw when the game makes it, including a possible second draw after a missed opportunity.

The original instruction stream still advances the clock, updates the random seed and applies action effects. The models use the existing checkpoint data. Restoring a slot discards pending predictions and test overrides. No extra data is sent to peers or stored in careers.

### Verify vehicle movement, contacts, elevation and opponents

With the private game library installed, run the following from the repository root.

```powershell
python -B scripts/web.py family
python -B scripts/web.py physics
python -B scripts/web.py physics-native
node scripts/physics-parity.mjs --tracks --long --races
node scripts/physics-parity.mjs --bot-tracks
node scripts/physics-parity.mjs --native --tracks --long --races
node scripts/physics-parity.mjs --native --bot-tracks
node scripts/auto-gas.mjs --physics-native
node scripts/jet-shortcuts.mjs --physics-native
python -B scripts/dev.py test
```

[The comparison](../scripts/physics-parity.mjs) checks the Family release against the read-only reference by default. Use `--native` to compare the diagnostic native build with that reference and run seventeen deliberate input changes in an isolated module. Each change must alter the expected outcome and disappear on restore.

Both comparisons check stereo samples and rollback state byte for byte at each tick. They cover speed settings, tuned extra seats, signed velocity boundaries, recovery and slopes. [Contact fixtures](../scripts/physics-contact-cases.mjs) include near misses, unequal masses, fatal hits, a four-car pileup, wall and jump thresholds, and the landing exception on tile 23. The harness discards a different input history and replays 12 ticks across a head-on collision, rebound, hard landing and fall.

[Terrain fixtures](../scripts/physics-terrain-cases.mjs) sample all 192 positions along each diagonal, off-course coordinates, takeoff thresholds, gravity, fractional carries and borrows, and a flight through touchdown. Independent rewinds cover a slope, launch and midair checkpoint. Three native input changes move the road lookup back one segment, cancel the initial climb and suppress a natural takeoff.

[Bot fixtures](../scripts/physics-bot-cases.mjs) cover all 32 headings, recovery timers, target order, random draws and boost lookahead. [Navigation fixtures](../scripts/physics-navigation-cases.mjs) switch between two, three and four human drivers, predict an incorrect seat assignment and replay the corrected inputs. Six native input changes exercise the pedals, target eligibility, boost path, steering, heading and crossing exit.

- `--tracks` samples all 36 original layouts, Switchback 37 and Skyline. It also compares 2,178 one-tick cases across 18 road cell types using temporary in-memory changes.
- `--bot-tracks` samples the same 38 layouts with two controller inputs and two bots for 420 ticks each, then replays a 12-tick window.
- `--long` extends a two-player, two-bot race segment to 5,400 ticks.
- `--races` uses [controller inputs](../scripts/fixtures/race-pads.mjs) to complete five multiplayer races. It checks lap transitions, gate counts, finish order and podium reload. In the two-player race on track 1 the podium appears with the last bot one gate short. The harness replays 12 ticks across each lap transition and podium, including correction of a deliberately wrong input history. A [solo replay](../scripts/fixtures/switchback-solo.mjs) then runs one lap of Switchback against three bots.

The [jet shortcut test](../scripts/jet-shortcuts.mjs) checks landings, checkpoint limits and lap credit with two cars. It reloads a midair snapshot and repeats the landing from a rollback slot.

Run the [network simulation](../scripts/family-simulation-test.mjs) to exercise the browser rollback timeline with delayed, dropped and duplicated packets, a pause, a journal replay and a change of seats. One worker runs native movement, another plays remotely on the regular Family engine and an additional Family instance verifies the native worker's restored bytes and corrected audio. The full-race test waits for both peers to confirm a shared checkpoint after the podium. Network delivery is simulated locally.

```powershell
node scripts/family-simulation-test.mjs --physics-native --full-race --auto-gas
node scripts/family-simulation-test.mjs --physics-native --full-race --two --switchback --auto-gas
node scripts/family-simulation-test.mjs --physics-native --full-race --three --championship
node scripts/family-simulation-test.mjs --physics-native --full-race --tour --auto-gas
```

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
node scripts/family-simulation-test.mjs --single-view --verify-audio --auto-gas
node scripts/auto-gas.mjs
node --test scripts/audio-worklet.test.mjs
node server/cloudflare/family-audio-check.mjs
node server/cloudflare/family-gas-check.mjs
node server/cloudflare/family-idle-check.mjs
node --test scripts/menu-pixels.test.mjs scripts/menu-view.test.mjs scripts/wait-timing.test.mjs scripts/race-transfer.test.mjs
node scripts/wait-parity.mjs
node scripts/wait-parity.mjs --local
node server/check-family-four.mjs --race --mixed-graphics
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
