# Family browser runtime

See [Family hosting](FAMILY-HOSTING.md) for setup, local testing and invitations. The family build runs a complete simulation per device. A device with several local seats runs one simulation and draws several cameras. The local server on port 8096 and the Cloudflare package use the [same release manifest](#phase-16-local-and-hosted-engines). The private laptop launcher embeds the library and uses the same native simulation.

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

The live pool uses two sizes. Allocate 16 slots using `_rnr_ring_stride()` and four full checkpoints using `_rnr_state_size()`. The last four hold the title, player selection and two recent synchronization points. The timeline only predicts while an independent race can still be rewound. The final return to the career, menus and purchases wait for confirmed inputs.

For a standard Family game each speculative slot is 4,088 bytes. It keeps the mutable race, input latches, frame number, announcer, score and mixer. The course, menus and career stay in place. A full checkpoint uses 269,712 bytes and includes the machine, session and space for the race record. Restoring a device checkpoint uses a temporary full-size allocation because the entire prediction ring is smaller than one full save. A custom competition adds its own record. Only full checkpoints can be restored outside the current race. These sizes are build dependent.

| Worker call | Contract |
| --- | --- |
| `_rnr_timeline_open(...)` | Reset the family timeline with the local slot pool, seats, start tick and pacing settings. Returns the address of the status words. |
| `_rnr_timeline_packet()`, `_rnr_timeline_accept(mask)` | Fill one fixed packet and pass the authenticated seat mask separately. |
| `_rnr_timeline_controls()`, `_rnr_timeline_step_frame(tapped)` | Write four held and four tap words. One clock call can correct multiple ticks. Bit zero signals advancement, higher bits count replayed ticks. A negative result indicates failure. |
| `_rnr_timeline_stop()`, `_rnr_timeline_replay(count)` | Discard speculation and flush confirmed runs on pause. Replay a validated run in muted chunks of 1–32 ticks during alignment. |
| `_rnr_ring_save(base, index)`, `_rnr_ring_load(base, index)` | Exercise the live rollback path during qualification and benchmarks. The pool belongs to the local worker. |
| `_rnr_state_write(ptr, size)` | Save at a completed tick after audio has been drained. Use an 8-byte aligned WASM allocation and the exact slot size. |
| `_rnr_state_read(ptr, size)` | Restore a local slot. Returns zero for incompatible or damaged data. Pointers are cleared on capture and rebound to the local instance. |
| `_rnr_state_hash() >>> 0` | Check for divergence across the entire session. This check has no authentication role. |
| `_rnr_play_step(a,b,c,d,pa,pb,pc,pd,replay)` | Send four held masks and four press edges for a family tick. Replay skips pixels. Drain audio when the advanced bit is set. |
| `_rnr_play_input(a,b,c,d)`, `_rnr_play_local()` | Accumulate local controller samples, then process one tick with the same native rules. |
| `_rnr_step_replay(p1,p2)` | Low-level machine step for the introduction, qualification and diagnostic tests. |

Phone testing uses one local seat and one camera with four simulated drivers. During an independent race, replay skips the camera projection. Only older input histories need the original dispatch cache and sprite overflow checks. The current intro and menu renderers can rebuild a frame directly.

## Phase 6D audio and rollback

The Phase 6D recovery builds use the earlier cache. Current builds use [native audio](#phase-15-native-audio).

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

The [vehicle model](../game/runtime/rnr_vehicle.c) implements steering, grip, acceleration, braking, drag, slope response, boost, speed limits, position updates and return-to-track movement in fixed-point C. Both browser builds and two private diagnostic builds use this model.

- `.local/family` and the embedded browser launcher **control the cars**. The [handoff code](../game/frontend/web/rnr_physics_check.c) supplies steering, speed limits, handling and displacement before the game stores the results. The position step reads the latest velocity so impacts between steps survive. Both the world and follow camera consume the resulting displacement.
- `.local/physics` observes the original instruction-driven simulation. It predicts each operation from the car's starting state and checks the resulting fields without changing them.
- `.local/physics-native` uses the same race decisions with local diagnostics. It supports one-shot test inputs. Comparison results never select which model to run.

The [scheduler](../game/runtime/v10_2_machine.c) batches five instructions per eligible displacement shift when no hardware event can intervene. The new path still runs much of the older arithmetic for timing and comparison. This is a correctness experiment. It makes no performance guarantee.

## Phase 8B contacts

Family covers three kinds of contact. The [contact code](../game/frontend/web/rnr_contact.c) supplies branch decisions and values at the instructions that consume them. The observer checks those same decisions without writing to the game.

- [Car collisions](../game/runtime/rnr_pair.c) use whole pixels, relative height, remaining laps, health and cooldown. The model determines which driver is protected, exchanges velocity on each axis using both car masses, and selects damage severity or a heading change. The next pair sees the cooldown immediately. A separate prediction checks the final health, headings, velocities and timers of both cars after separation.
- [Road contact](../game/runtime/rnr_wall.c) covers straights, crossings, junctions, bends, clearance above a wall and falls. The model uses the direction of travel for the rebound and the car's heading for rotation. The installed game library supplies the orientation and reflection tables.
- [Landing](../game/runtime/rnr_vehicle.c) uses the change in vertical speed and the previous road tile. A hard landing bounces the car and reduces each horizontal component by adding a half and a quarter of its value, rounding down separately.

In the Family release, the existing instruction stream still supplies timing, fixed separation steps, individual damage stores, wreck cleanup and sound events. A collision can occur between steering and position integration. Each decision reads the current checkpoint data at the point of use, so rewinding across an impact requires no extra saved state.

All persistent inputs come from the existing checkpoint. No diagnostic counters, pending calculations or test input flags enter a save. A restore clears pending test inputs. The Family release omits diagnostics and test overrides. The Family preflight rejects both diagnostic loaders.

## Phase 8C terrain and jumps

In both browser builds and `.local/physics-native`, [the elevation handoff](../game/frontend/web/rnr_elevation.c) supplies the road and flight results to the simulation. The read-only build checks those results independently.

- [Terrain](../game/runtime/rnr_terrain.c) projects world coordinates onto the two road axes and samples the live course grid for cars and track objects. Each straight has six segments. The model interpolates the floor and projects the car's horizontal movement onto the slope, rounding each component separately. If the row or column falls outside the course, the model preserves the same partial coordinate updates as the reference.
- [Air motion](../game/runtime/rnr_air.c) decides when a car loses contact, chooses its launch height, integrates the fractional and whole height, and applies gravity. The 8B landing decision sees the new speed before the final clamp. Every step reads current machine state, including after a rollback into a jump.
- The native builds batch four instructions per eligible vertical shift. The scheduler checks the time to the next hardware event first. Most of the timed instruction stream still runs, so this phase does not establish a speed improvement.

## Phase 8D opponent driving and targeting

In both browser builds and `.local/physics-native` the C models control the following decisions. The read-only build checks these decisions against the original game.

- [Navigation](../game/runtime/rnr_navigation.c) chooses the heading from the live course exits, respects delays and holds the approach direction across a crossing. After the road sample, it updates the previous, current and next cells. P3 and P4 keep their route history when a human takes over. Only computer-controlled cars receive automatic steering, pedals, target selection and boost decisions.
- [Driving](../game/runtime/rnr_bot.c) sets the corner speed limit, applies throttle or brakes, handles the wait and recovery when moving backwards, and steers toward the lane or the next bend. At a junction it checks the intended exit.
- [Targeting](../game/runtime/rnr_rival.c) checks other cars in the original order using their health, remaining laps, direction, lane, distance and cooldown. Boost decisions check the current tile and two cells ahead. The [handoff](../game/frontend/web/rnr_rival_check.c) reads each random draw when the game makes it, including a possible second draw after a missed opportunity.

The original instruction stream still advances the clock, updates the random seed and applies action effects. The models use the existing checkpoint data. Restoring a slot discards pending predictions and test overrides. No extra data is sent to peers or stored in careers.

## Phase 8E race progress and results

Both browser builds and `.local/physics-native` supply race progress decisions to the timed stores and branches. The read-only `.local/physics` build compares the same decisions without changing them. All builds use the existing checkpoint format.

- [Checkpoints and laps](../game/runtime/rnr_lap.c) use the current course markers. A match at the next marker earns one credit. Matching the following marker can earn two. A jet shortcut credits the intermediate gates before the normal scan. Reaching the end marker arms the line. Crossing requires the correct incoming tile and a position inside the line along that tile's axis. The reverse marker advances separately, even when the wrong-way warning is already playing.
- [Standings](../game/runtime/rnr_standings.c) compare cumulative checkpoint credits, then time since the last credit. A live tie shares a rank. When several cars finish in one pass, the first car processed takes the first available place. Each car earns a place only when its remaining laps reach zero. Retired drivers keep their assigned places. The podium fills vacancies using each remaining car's checkpoint cursor on its current lap, with the lower car index winning a tie. The game then stores both the rank of each car and the car in each rank.
- [Race end](../game/runtime/rnr_finish.c) waits for all active humans, including extra controllers latched at the last input pass. Solo races wait for P1. A race with no controllers uses the first group of finishers. The countdown pauses for pending events, using the value sampled before the branch. An interrupt that clears the queue after that read cannot shorten the countdown. A bot may still have laps left when the race ends.

The [lap](../game/frontend/web/rnr_lap_check.c), [placement](../game/frontend/web/rnr_standings_check.c) and [finish](../game/frontend/web/rnr_finish_check.c) handoffs read current machine state at each decision. The timed instruction stream still runs, including the individual credit increments, event queues and transitions. The existing career and tour code consumes the completed podium. No timing improvement is assumed.

## Phase 8F pickups, damage and recovery

Both browser builds and `.local/physics-native` control these decisions. With Original opponents, `.local/physics` checks them without changing the simulation.

- [Pickup detection](../game/runtime/rnr_pickup.c) samples the live course strips under and around a car. The [pickup handoff](../game/frontend/web/rnr_pickup_check.c) checks height, both tile halves, oil spin, wallet carry, charge limits, repair capacity, sound cues and removal. Existing player hooks apply extra-seat credit, Pit Crew and Reserve bonuses, and the 60-tick pickup notification.
- [Damage](../game/runtime/rnr_damage.c) accounts for the separate health subtractions in a collision and the later clamp to zero. The [impact handoff](../game/frontend/web/rnr_damage_check.c) also handles track hazards, repeated terrain damage, object hits, knockout credit and wreck initiation.
- [Recovery](../game/runtime/rnr_respawn.c) covers both a stationary wreck and a fall off the road. The [recovery handoff](../game/frontend/web/rnr_respawn_check.c) advances the explosion and return timers, uses the existing random draws for debris, and restores the car's heading, motion and armor. A return from a fall holds the delay until the car reaches the road, then brings it back above the surface.

Each handoff reads the current machine state. The instruction stream still schedules the passes, advances the random generator and runs event queues and audio playback.

## Phase 8G race objects

Both browser builds supply inputs to the object handlers and can run parts of the update directly. The observer checks the results before individual branches and stores.

- [Placement](../game/runtime/rnr_object_spawn.c) preserves the fractional part of the driver's position for moving objects. Smoke starts on a whole pixel. A split copies the parent's live position and assigns separate velocities to the three new objects.
- [Movement](../game/runtime/rnr_object_motion.c) advances signed velocities on two wrapping 24-bit axes. It also handles tracking, road clearance, height, gravity and the first bounce of a fragment. A second landing retires that fragment.
- [Contact](../game/runtime/rnr_object_hit.c) checks ownership, health, remaining laps and the distance along each axis. Touching the outer edge counts as a miss. A tracking object keeps a valid target. When acquiring a new one, equal distances favor the later seat.
- [Lifetime](../game/runtime/rnr_object_life.c) covers the 24-slot pool, a lower limit of 17 for smoke, timers, ownership changes, splits, impact and expiry frames, and race position markers. A newly allocated slot later in the scan can run immediately. An earlier slot waits until the next pass.

The [scheduler](../game/runtime/v10_2_machine.c) can advance a slot scan, a horizontal coordinate or the object's height in a single call. It accounts for the original bus events, register flags and clocks. It falls back to timed steps if a hardware event could occur, the machine state is unexpected or a test override is pending. The original dispatcher still orders active objects and calls their handlers. The counters record work done directly and do not measure a frame rate improvement.

Building `physics-native` also runs the [scheduler comparison](../game/tests/native/test_rnr_object_span.c) under Node. It uses synthetic memory across all 24 slots, compares 15,360 updates against individual instructions, and checks that a rejected update leaves the machine untouched. Only the temporary instruction timing record may differ until the next ordinary step, after which the entire machine must match.

## Phase 8H browser integration

The embedded browser launcher and Family both use the native physics, race progress, recovery and object models. The slot scan batches four instructions for a live slot or six for an empty one, including the loop branch. The timing test compares both paths across all 24 slots, including the last iteration. The browser release omits comparison counters and input overrides. Family preflight requires the opponent interface and rejects diagnostics and embedded game data.

## Phase 9 computer drivers

Open **Gameplay editor → Difficulty → Computer drivers**. Select a driving style for a seat to enable its skill selector. Each seat defaults to **Original** and uses the existing in-game difficulty unless you change it in the editor. Balanced, Cautious and Aggressive each offer Beginner, Skilled and Expert. Styles affect target speed, braking distance and passing clearance. Skill affects pace, anticipation and drift correction. The selected vehicle and upgrades still set the physical limits.

The [planner](../game/runtime/rnr_opponent.c) takes an integer sample of the road, ordered checkpoints and cars. It follows the approach through junctions, looks beyond gaps, steers away from marked hazards and chooses a passing lane using relative velocity. A missing entrance can be recovered from the next checkpoint. The [adapter](../game/frontend/web/rnr_opponent_driver.c) applies direction and pedals just before the car reads them. It checks which seats are computer controlled on the current input pass. Humans always retain their controls. The planner skips demos, countdowns, falls, recovery and finished cars. The existing game handles item use, recovery timing, sounds and race transitions.

The optional `opponents` array has four seat codes. Zero selects Original. Codes 1–9 use `1 + 3 * style + skill` with zero-based positions in the lists above. All-zero arrays are omitted, preserving earlier fingerprints. The settings travel with the invitation and career. The game checks them against each rollback slot without increasing its size. The planner has no persistent state outside the input sample.

Changing presets preserves the host's difficulty and profiles. They stay local when publishing shared Family tuning. An exported race file includes them, guests see them before joining, and local quicksaves use separate slots for different choices. Reset computer drivers to return all seats to Original.

For a one-camera phone check, run `node scripts/mobile-bench.mjs --opponents --rounds 2` against the Family build. After normal qualification it uses one local controller, simulated remote inputs and two custom computer drivers. Each of 60 trials discards four ticks of wrong remote input, replays the correction, and compares every stereo sample and the full rollback slot to a clean run. Timing includes restoring the slot, capturing the ring and reading audio. Browser compositing and network delay are outside the test.

## Phase 10 independent races

Both browser builds start new races in WebAssembly. Career supports one to four human drivers. Local Versus supports one or two. Attract demos in fresh sessions also use the independent race engine. Pre-migration races retain the compatibility engine. The standalone Windows launcher keeps its existing behavior.

1. [Grid import](../game/frontend/web/rnr_grid10.c) reads the prepared track, garage, rules and private library once. It derives starting positions, terrain, checkpoint order, items and driver configuration. Each worker keeps the course separate from mutable race data.
2. [Race control](../game/runtime/rnr_race.c) latches buttons every display tick, advances the world every third tick and owns the countdown, pause, retirement, progress, standings and finish. [Movement](../game/runtime/rnr_motion10.c) and [events](../game/runtime/rnr_events10.c) handle steering, jumps, collisions, pickups, drops, damage and recovery. These modules take typed data and inputs. They never read console addresses or wait for a CPU instruction.
3. [The host](../game/frontend/web/rnr_race_host.c) sends one set of cues per tick to the announcer and sound processor. [The view](../game/frontend/web/rnr_race_view.c) builds a separate read-only picture for the existing cameras on demand. Rendering and audio never drive physics. At the end, the host transfers places, laps, credits, retirements and bonuses once before the podium and career screens take over.

Expect some handling differences from earlier releases. Applying throttle helps cars climb and clear powered ramps. The Original drivers use the selected difficulty, the route planner for steering and the existing pedals for recovery and straight sections. Optional driving profiles remain per seat. Phases 11 through 13 extended independent execution to the rest of the session.

## Phase 11A independent driver selection

New careers in both browser builds enter the [WebAssembly selector](../game/frontend/web/rnr_driver_menu.c) when a driver's card finishes fading in. Left and right skip drivers taken by earlier players. A held direction moves once, and distinct taps on adjacent ticks both count. The active controller alone can confirm. The selected ID returns to the existing announcer, profile storage and transition code once per turn. An earlier career already on an interactive card finishes that choice using its original controls.

The [renderer](../game/frontend/web/rnr_driver_art.c) reads the local library and installed driver pack. It draws the portrait, name, home, bonuses and rotating globe without needing a previous video frame. The globe slides into place over 14 ticks without locking the controls. Texture sampling differs slightly from the original. The browser still applies HD masks and the custom coastal landscapes. The selector clocks the existing sound processor for music and navigation clicks. The scene controller handles the fade and the handoff to the next screen.

Run these checks after building the local and Family targets.

```powershell
node scripts/driver11.mjs
node scripts/local-race10.mjs
node --test server/family-migration.test.mjs scripts/rollback-qualification.test.mjs
```

The [driver test](../scripts/driver11.mjs) covers one to four players, all 15 standard slots and eight custom slots, save and restore during movement and fade-out, HD masks, sound samples, assigned grid voices and a change of menu engine between players. The offline worker test also checks that the restored card redraws correctly and an invalid driver cannot replace live state.

## Phase 11B independent career shops

Both browser builds use the [WebAssembly shop](../game/frontend/web/rnr_shop.c) for the career dealership, garage hub and equipment counter. Each visit takes control at full brightness. Only the current player can browse or confirm, including players three and four during their turns. The menu advances the existing audio clock every tick.

* The [dealer](../game/frontend/web/rnr_shop_art.c) shows the three local models. Left and right select a car. Up and down select Exit, Buy or a paint color. Confirm applies paint to the preview. A color already reserved by another driver is unavailable. Buying the same model in a new color counts as a full replacement and resets its upgrades.
* The [garage](../game/frontend/web/rnr_garage_art.c) shows the current driver and rival, both vehicles, credits, division progress and equipment. Left and right cycle between racing, buying equipment, changing planet, buying a car and options. Returning from a shop leaves its icon selected.
* The [equipment screen](../game/frontend/web/rnr_parts_art.c) uses each chassis's directional layout. A purchase applies the next available level or adds one charge. The limits are three upgrades and seven total charges. The rules pack supplies prices and the assigned Fleet design supplies the equipment.

Career and Versus share the original dealer's rail positions at pixels 82, 140 and 196. The selection changes immediately. The claw travels two pixels per tick from its current position, so a second tap can reverse it or send it across both bays. Effect 27 starts the motor. The stop cue sets sound flag 13 on arrival or exit, including a return to the garage during a slide.

A sale commits the new car, loadout and balance once. The claw finishes aligning over the selected car, waits for the turntable, then descends, lifts the car and carries it to pixel 254. The transition receives only an exit request. The saved state includes the claw position, motor and rotation, so both renderers and the HD masks agree after a restore.

The scene controller sets up these screens, handles options and passes control to the next driver. Phase 11D covers division reviews, travel and trophy presentation. Versus has its own shared menu flow. The separate late-join garage continues to use the career module.

Run these checks with both browser builds installed.

```powershell
node scripts/shop11.mjs
node scripts/dealer-claw.mjs
node scripts/fleet-check.mjs
node scripts/tour-check.mjs
node scripts/local-race10.mjs
```

The [claw checks](../scripts/dealer-claw.mjs) follow the rendered carriage and isolate the motor in the stereo output during selection, reversal, purchase and early exit. The [shop checks](../scripts/shop11.mjs) cover held directions, consecutive taps, paint reservations, insufficient funds, edited prices, replacement, upgrade limits and independent wallets. They restore a purchase during the claw animation and again during the exit fade, then compare the result with an uninterrupted run. A separate replay crosses from an earlier shop version to the new one between player turns. The offline worker rejects a nonexistent showroom slot even with a matching checksum. The browser checkpoint test compares a partially completed sale on the creator's device with replay by a guest.

## Phase 11C race finishes and career results

In new browser races each crossing fixes that car's place. The car rolls past the line and slows down. Unfinished drivers keep racing for 105 display ticks after the last human finishes. The cameras fade together over the final 15 ticks. If everyone retires, the shorter 45-tick exit remains. The display stays black during loading, including after a rewind with no previously rendered picture.

Computer drivers check the route, closing speed and projected touchdown before using jets for a pass or to evade a hazard. They take corners at their chosen skill level and check the distance to traffic behind them. [The Warrior tests](../game/tests/native/test_rnr_warrior.c) cover jumps in each direction, unsafe approaches, human controls and a second car crossing during the coast. These decisions use the same saved race state on every device.

In a career, [the podium](../game/frontend/web/rnr_podium.c) takes over at the next results visit. The [renderer](../game/frontend/web/rnr_results_art.c) moves each card and its HD portrait together. The announcer calls the first three places as the cards appear. A fresh confirmation on any participating controller advances the review. The [results rules](../game/runtime/rnr_results.c) settle the first two profiles on exit. The existing extra-driver and tour records settle on the first confirmed order. A retired driver receives placement points and forfeits prize money. Continuing alone as P2 keeps that driver's controller, car, balance and cumulative points.

The results rules determine division length, qualification, promotion and the trophy recipient. Versus scores each match independently.

```powershell
node scripts/results11.mjs
node scripts/tour-check.mjs --results
node scripts/race-audio.mjs
node --test scripts/race-transfer.test.mjs
node scripts/family-simulation-test.mjs --three --full-race --tour --switchback --verify-audio
```

## Phase 11D division reviews and planet travel

New local and Family browser careers use one division per world. The garage shows the current world and upcoming race. The standard calendar has 8, 10, 12, 14, 14 and 14 races across the six worlds. The first half uses the former B opponents and the second half uses the former A opponents. Both halves share one score. The existing qualification thresholds, payouts, launches and final trophy apply.

The scene record stores the schedule in a previously unused byte. Older checkpoints keep their two divisions. When replaying an older input journal from the title, the worker selects its schedule before driver selection and retains the schedule across exports, seat changes and subsequent saves. Versus and custom tours keep their separate rules.

The [career review](../game/frontend/web/rnr_review.c) opens at the end of a division or from the planet icon in the garage. Automatic notices advance after five seconds or a fresh confirmation from any participating controller. Use Left or Right to change a choice and confirm to accept. Holding a button across screens cannot select the next answer.

* If nobody qualifies, the team repeats the division with its cars, money and career points. Division points reset.
* If one of two drivers qualifies, only that driver can choose to advance alone. The prompt defaults to No and waits for input. Declining repeats the division after the final race or returns to the manual review in the garage. A solo P2 keeps the second controller and the same driver profile.
* Three or four drivers advance together if anyone qualifies. A promotion by P3 or P4 also clears the division points in the temporarily stored P2 profile.
* Custom tours advance on their schedule and wrap around after the last planet. Manual review cannot skip ahead in a tour.

The [scene renderer](../game/frontend/web/rnr_review_art.c) draws the notices, launch and Hall of Heroes from the local library. Press Start after the first half second of a launch to skip to its fade. The scene controller manages the handoff to the next garage and the sound interface plays the launch cues.

The compatibility schedule test starts at the title and scripts race finishes through the original 320 rounds across Rookie, Veteran and Warrior. The current browser progression tests below exercise the shorter schedule. The separate multiplayer simulation drives a full race with delayed inputs and checks the audio and game state after rollback.

```powershell
node scripts/review11.mjs
node scripts/divisions11.mjs
node scripts/results11.mjs
node scripts/tour-check.mjs --results
node scripts/local-race10.mjs
node scripts/family-simulation-test.mjs --four --full-race --verify-audio --auto-gas --objects
```

## Phase 12A title and player setup

On a fresh start the [opening controller](../game/frontend/web/rnr_opening.c) takes over on the first tick after the neutral title at frame 1045. Both browser builds handle the title, main menu, player count, difficulty and exit fade in WebAssembly. The [renderer](../game/frontend/web/rnr_opening_art.c) reads the local library and reconstructs the scene after a muted replay or a checkpoint restore. It shows each selection as soon as it becomes active, which can display a label or cursor one frame earlier than the old graphics upload.

P1 opens the menu and chooses New Game, Password or VS. Mode. New Game supports one to four local drivers and two to four seats in a Family room. Canceling controller setup leaves the count selected. Release the confirm button before opening setup again. In a room the seat count stays locked. P1 can take as long as needed to choose multiplayer career difficulty. Password and Versus retain one or two controllers.

## Phase 12B options and alternate starts

The [garage options](../game/frontend/web/rnr_options.c) control music, effects and Larry separately. Use Up or Down to move, then confirm to toggle the setting or exit. On Larry's line, L and R step through the previews and Select repeats the current one while speech is on. The settings apply to the whole session and survive the return to the title. Each driver's garage accepts that driver's controller, including a solo player continuing on P2.

[Password entry](../game/frontend/web/rnr_password.c) supports one or two players. Each controller edits and confirms its own code. Invalid codes stay on the keyboard for correction. Valid codes restore the driver, car, equipment, balance and progression before entering the garage or Hall of Heroes.

Leaving the title idle starts an exhibition on the independent race engine. The demo reads recorded controller runs from the local library. Automatic acceleration leaves those inputs alone. Press Start to return early or let the recording end. The demo never pays prizes or advances a career.

## Phase 12C local Versus

[Versus](../game/frontend/web/rnr_versus.c) supports one or two local players. Pick drivers and cars in turn, then use the independent cursors in the shared garage. Inspect the fully upgraded equipment, change cars, choose a planet or adjust options. The course rotates from 1 to 31 independently of the planet. If a seat has a Fleet design, its handling, armor and equipment apply at full upgrade. Both players must be ready to start a two-player race. The results screen updates the match score once and returns to the garage for another race. To leave, press Select in the garage and confirm Yes. Match scores stay separate from career points.

## Phase 12D startup and grid preparation

New games in both browser builds enter the [scene controller](../game/frontend/web/rnr_flow.c) at power-on. It owns the [intro](../game/frontend/web/rnr_intro12.c), title, scene changes, driver turns, race launch, payouts, division changes and return to the garage. The outgoing scene fades before the next one accepts fresh input. The startup test compares every displayed frame from both splash screens through the title against the earlier renderer.

[Grid setup](../game/frontend/web/rnr_grid12.c) combines the current profiles with the schedule, rules, equipment and opponent selection. The [map loader](../game/frontend/web/rnr_map12.c) and [sprite loader](../game/frontend/web/rnr_sprite12.c) prepare the course and car graphics from verified local data. The independent race consumes the resulting grid. At the podium the game records both the place of each car and the car occupying each place. The finish coast, in-race credits, placement prizes and division points have distinct rules. Retiring keeps any collected cash and placement points but forfeits the prize.

### Comeback Spin

The [wheel controller](../game/frontend/web/rnr_wheel.c) uses the finished race's random state and the frame of the driver's button press. The [prize code](../game/frontend/web/rnr_prizes.c) applies the result once, when the wheel stops. The browser [draws the wheel](../web/prize-wheel.js) from a copied view. Animation speed and reduced motion have no effect on the result.

The full scene checkpoint holds the spin phase, prize list, winner, destination, used worlds and each driver's Nitro override. Ready, spinning, awarded and exit each mark a save boundary. Previous Family builds replay with their original podium timing so recorded garage inputs stay aligned. See [Comeback Spin rules](MOTORSPORT.md#comeback-spin) and run `node scripts/prize-wheel-check.mjs` against a built Family engine.

The wheel uses the race announcer's voice bank and saves playback progress in the scene checkpoint. It calls the eligible driver's name when the wheel opens and plays the original “Whoa!” once on the award frame. Both cues respect the Larry setting.

To replace the shared “Comeback spin for” recording, put FFmpeg on the path or set `FFMPEG` to its executable. Run `node scripts/comeback-voice.mjs take.mp3 startSec endSpinSec endForSec` with the three timestamps in seconds. Mark the pause before “for” and stop before the recorded name. Reconfigure and rebuild both web engines to embed `game/content/comeback-spin.brr`. The game appends the driver's own name clip or stops after “spin” if the name is missing. Builds without the shared recording play just the available name.

## Phase 13 audio and drawing

The [sound interface](../game/frontend/web/rnr_sound.c) installs shared samples, effects and the opening song directly from the library. At each grid it replaces the song bank, rotating through the five tracks. The session clock drives the [native score and mixer](../game/runtime/rnr_audio15.c) through this interface. Historical engines retain the earlier compiled sound driver and DSP.

The game saves song selection, command acknowledgements, speech playback and mixer state. During a race, compact slots keep the mutable audio state while the menu record stays fixed. The browser only replaces samples that have yet to play. Scene renderers reconstruct their own pictures after a muted replay or restore. No previous video frame is required. The browser handles devices, networking, storage, HD composition and playback.

### Verify startup, transitions and sound

Build both browser targets first. The following tests use the local library and keep checkpoints on the test device.

```powershell
python scripts/web.py family
python scripts/web.py build
node scripts/intro12.mjs
node scripts/opening12.mjs
node scripts/options12.mjs
node scripts/password12.mjs
node scripts/versus12.mjs
node scripts/map12.mjs --race
node scripts/flow13.mjs --all
node scripts/flow13.mjs --local --all
node scripts/flow13.mjs --family-preset --all
node scripts/flow13.mjs --legacy --all
node scripts/race-audio.mjs
node scripts/local-race10.mjs
node --test scripts/menu-pixels.test.mjs scripts/portrait-scenes.test.mjs
node --test scripts/rollback-checkpoint.test.mjs
```

The map test compares grids covering the original 36 tracks, both opponent tiers, track 37, an authored course and edited rules. It drives one complete race per human count. The flow test drives two consecutive four-player races and compares stereo samples and state after full restore and replay from the player-count screen. The Family test also exercises prediction rollback. The progression test uses controller inputs to retire each driver in sequence. It checks balances, automatic reviews, travel and the P4 trophy after 30 Rookie starts. Use `--all` to add the 58 Veteran and 72 Warrior starts. Use `--local` to check the laptop build and `--legacy` to verify 60, 116 and 144 starts for older careers. Both tests check that the compatibility main CPU executes zero instructions.

## Phase 14 compatibility retirement

The Phase 14 primary engine removed the generated main CPU, timing tables, bus scheduler, PPU and legacy renderer. The [startup code](../game/runtime/rnr_native_machine.c) initializes the fields retained in the checkpoint hash. Original Phase 14 saves still run with that release's sound processor and race rules.

### 14C. Hosted Family site

The first native release and the follow-up with landing, oil and finish fixes have different replay hashes. Keep both historical builds available. A journal that selects an earlier scene transition still needs the corresponding loader. The current routing table follows below.

## Phase 15 native audio

The [score decoder and bank inventory](SCORE15.md) describe the five music banks, 32 effect slots, envelopes, pitches, voice samples and control events. The offline trace and differential harnesses require a verified local library. They produce counts and hashes. The Family build needs no private game data at compile time.

* The [sequencer](../game/runtime/rnr_score15.c) schedules tracker operations, tempo changes, channel allocation, modulation and mixer writes on a common integer clock. Timing depends on the event, including whether a score read crosses a page. The game can interrupt the score between voices. No sound CPU instruction stream runs in new games.
* The [stereo mixer](../game/runtime/rnr_mixer15.c) decodes BRR blocks, interpolates samples, applies envelopes and balances eight voices. Writes can occur inside a sample. Its checkpoint preserves partial samples and pending register changes. The [browser bridge](../game/runtime/rnr_audio15.c) binds immutable tables and samples from the private library, including after a cold restore. A checkpoint stores the active song ID and 1,656 bytes of total audio state.
* A 16-entry buffer caches raw stereo and ending state for exact repeats. Reuse requires the same end clock and a byte-for-byte match of the full starting audio state after command writes. The game mixes live commentary on every pass. A different effect triggers a fresh render. No cache entry is transmitted or saved.
* The reference processor sometimes completed an instruction across a frame boundary. Native playback uses exact sample time. In the four-seat race comparison the continuous music and effects match across 4,291,632 stereo pairs. One commentary cue starts one sample earlier. The comparison accounts for the music level under the voice. Replaying the same native build must match every sample in each tick, including changed predictions.

## Phase 16 local and hosted engines

Run `python scripts/family-release.py` to verify all four engine pairs or prepare missing ones in ignored folders. A full Git checkout and the project Emscripten toolchain can recreate older builds without switching branches. [The installer](../scripts/prepare-compat.mjs) verifies all eight digests before writing any file. It accepts four optional source directories in order of compatibility, primary, previous and first. A file with an unexpected hash stops preparation.

| Career history | Engine directory under `.local/native-only/` | Authenticated route under `/family/build/` |
| --- | --- | --- |
| New games | `preview/` | `rnr.js` and `rnr.wasm` |
| Second Phase 14 release | `previous/` | `previous/` |
| First Phase 14 release | `first/` | `first/` |
| 12B–13 and older histories | `compat/` | `compat/` |

The worker downloads a recovery engine only on demand and tests its speed once per visit. Each device verifies the original input journal and state hash. The room uses the primary release ID, while the career retains its replay version and older transition flags. Returning to the title selects the primary again. Unknown versions and invalid checkpoints fail before replacing the running game. The public shell excludes all four builds, private data, title snapshots and saves. See [hosting and deployment](FAMILY-HOSTING.md) for private storage and device approval.

The regular launcher uses port 8096. The migration preview on 8098 has a separate origin and approval registry. The single-engine previews on 8097 and 8099 are for isolated tests. The [embedded laptop launcher](DEVELOPMENT.md#browser-startup) has a separate local recovery path for older quicksaves.

## Weapon damage

The editor, presets and invitations express [damage in HP](MOTORSPORT.md#weapon-damage). Rules omit `weaponDamage` when every value matches the defaults. A custom table keeps the original ten entries in equipment ID order unless Inferno damage changes. A tuned Inferno adds a zero for the Grappling Hook and the damage per flame hit. Nitro and Jump Jets stay at zero. The host and guests validate the same table before play. The browser converts it to half points when loading the native engine. Each vehicle carries its remaining half point through rollback. A dropped oil slick records which cars it already damaged. Once lit, both dropped and course slicks remember the igniter until the next grid. Restoring a checkpoint also restores the remaining fuel, burn timers and spray audio position.

New races default to 4 HP per Dynamite blast. When resuming older careers with Dynamite, `careerRules` sets an explicit 3 HP override for the entire journal. Run the four-browser check below with `--custom-damage` to verify that all guests see the 2 HP override before joining and that the blast uses it in the race.

## Grappling Hook

[Equipment type 10](MOTORSPORT.md#grappling-hook) uses one race object for both flight and reeling. It advances in four 7-unit steps per physics update up to 352 driving-plane units from the firing car. A taut cable applies velocity to both vehicles before movement, wall checks and pair collisions. The collision decides damage and releases the cable. The hook has no entry in the ten-value damage table.

The line can span the inside of a connected bend. Reach and visibility apply through the initial catch. After that, coasting, wall contact and natural hops by either car leave the cable attached. A scrape adds one unit of strain per physics step when the cars close by less than about two units per step. Other steps relieve two units. At 16 units of strain the line breaks. A direct collision still resolves damage and attack credit. Each car keeps half its incoming velocity.

The shooter's Jump Jets relieve strain. Near the target the winch eases the sideways pull across the landing lane while preserving speed down the road. Clearing the other car releases the line without a hit or a reversal. The winch tracks the jet direction independently of checkpoint credit. A deliberate jet by the target still breaks the line. Family saves with earlier hook inputs use `hookTicks` to replay those inputs with the earlier physics. New inputs use the current rules.

Run the native `rnr_hook` test for wall slides, breaking strain, jet timing, checkpoint credit and midair replay. Run `node scripts/grapple-check.mjs --frames` to check a long shot, each player's view, sparks and mid-pull replay. Use `node scripts/family-simulation-test.mjs --grapple --mesh --full-race --objects --verify-audio` to check four players with delayed inputs and seat changes.

## Timed Dynamite

[Equipment type 9](MOTORSPORT.md#dynamite) uses a rear weapon slot in the race object pool. A successful tap spends one charge. Each bundle stays still for 40 physics updates at 20 Hz, then applies damage once within a radius of 40 world units. Its slot remains visible for six more updates. The camera doubles horizontal distances, so the warning ring spans 160 × 80 pixels. A pause stops the fuse. The remaining lifetime, animation, owner and position are part of the existing race snapshot.

Nearby active humans trigger shared warning ticks with 20, 10, 5 and 2 updates remaining. The effects mixer uses the historical queue's expiry byte for the warning cursor during native play. The sound chip receives the explosion cue even if no car is hit. Dynamite and the Vulcan use separate sets of spare inventory counters, so both can be installed alongside a stock weapon. Older journals through `62f3e4c4` cannot declare Dynamite.

Run `node scripts/vulcan-check.mjs --frames` to check the shop, held input, frame 120 blast, mid-fuse rewind and stereo output in both browser engines. Run `node scripts/family-simulation-test.mjs --dynamite --mesh --full-race --objects --verify-audio` to finish a four-player race with the minigun and Dynamite together under delayed input. After staging the local Worker, run `node server/check-family-four.mjs --worker --race --mixed-graphics --dynamite` to verify one guest drop across four browser cameras.

## Phase 22 · Pocket Rocket and Vulcan Minigun

The [Family preset](MOTORSPORT.md#phase-22--pocket-rocket-and-vulcan-minigun) adds model 5 as a fourth dealer choice on each planet. Career and Versus show all four cars at once. The display maps the recorded three-slot window onto four fixed bays, keeping the original motor timing and purchase history intact. RNF3 supplies six dealer rows. Five-row RNF2 and Fleet-only RNF1 data still select the original lineup.

Shared Family settings from before equipment version 3 gain the sixth dealer row on read. Version 4 replaces Nitro with Dynamite on B for the previous default Pocket Rocket with Vulcan on X and Jump Jets on Y. A new revision refreshes browsers following Family. Removed cars, other equipment combinations, later edits, Fleet designs, named presets and career journals keep their own rules.

For a lineup with the Pocket Rocket, the local worker draws 17 angles at nine inclinations and mirrors them to cover all 32 headings. It derives the standard sprites from 288 × 288 masters and transfers the packed 4-bit artwork to the local display once (6.05 MiB). The Remastered renderer shares up to 48 painted race poses across cameras. The native compositor supplies the visible pixels, heading, tilt and paint for each car. The artwork stays out of peer traffic, journals and rollback snapshots. Engines without pose metadata retain the standard sprites.

The other five dealer models and the three remaining Fleet bodies use [local meshes](../web/bodywork.js). The display renders 288 × 288 poses on demand and keeps up to 80 indexed poses for reuse across paints. The 48 painted slots are shared with the Pocket Rocket. Two separate slots hold the larger parts and pit images. A Remastered camera adds four 48 × 48 road patches (36 KiB total) to its recycled transfer buffer. Their RGB channels restore the track under each original silhouette and their alpha carries foreground priority. The display composites in native car order. Menu scenes carry the visible turntable or parts background with a cutout for controls and equipment.

Equipment type 8 is the Vulcan. Each purchased tier supplies six rounds, including on lap refill. The live counter stores individual rounds. The two other equipped items determine which unused counter in the original eight-item wallet stores the Vulcan tier. All three equipment codes must be installed before looking up a counter. A hit deals half a health point by default. The race saves that fraction, the firing cadence, the bot burst counter and the gun sound position along with normal rollback state.

Run these checks after building both browser engines.

| Command | Coverage |
| --- | --- |
| `node scripts/vulcan-check.mjs` | Buy and upgrade in Career, fire and refill during a lap, restore mid-burst and verify Versus |
| `node scripts/rocket-remaster.mjs --screenshots` | Verify Pocket Rocket detail, paint and occlusion in both browser builds. Save comparisons in `.cache/rocket-remaster/` |
| `node --test scripts/bodywork.test.mjs` | Check all 2,304 new driving poses, dealer portraits and paint changes |
| `node scripts/model-remaster.mjs --screenshots` | Exercise all five dealer and three Fleet models in both browser builds. Save comparisons in `.cache/model-remaster/` |
| `node scripts/password12.mjs` | All 1,320 item orders, plus an extra car password that Original must reject |
| `node scripts/family-simulation-test.mjs --vulcan --mesh --full-race --objects --verify-audio` | Four independent players, delayed inputs, seat changes, corrected sound, podium and journal replay |

## Phase 21 flexible equipment

Family build `0fd7b131` is 392,704 bytes before compression. A player-controlled Dirt Devil, Marauder or Air Blade requests tire sound 10 when grounded lateral speed reaches 25 in either direction on a grip update. The sound chip chooses among the three original squeals. Larry checks the named car again during the name and drops a pending damage warning if it recovers, wrecks or finishes. The sound chip and speech cursor affect the replay checksum, so existing native journals from the mobile update through `ae5697dd` use the awards engine. New careers use the new sounds.

Family build `ae5697dd` is 392,295 bytes before compression and can replay careers from `7b03525c`. During career and versus awards, the soundtrack follows elapsed frames since the starting grid and the announcer's volume cue. This keeps the same MP3 or selected SNES track playing even after the podium animation ends.

Family build `7b03525c` is 392,227 bytes before compression. Players can activate Nitro after takeoff, before using Jump Jets or on the same physics update. Airborne thrust depends on the boost timer and player control, independent of Jet shortcut credit. Computer drivers keep their previous behavior. Phase 21 builds `d6e9ff2c` and `92297d2d` ignored some of these presses, so their input journals are incompatible with this build. Run `node scripts/family-simulation-test.mjs --vehicles --mesh --full-race --objects --verify-audio` to check both orders under rollback.

Dealer and Fleet rows use three distinct equipment IDs in the existing SNES Y, A, X order. The [browser controls](MOTORSPORT.md#phase-21--flexible-equipment) label them X, B, Y. The [equipment adapter](../game/runtime/rnr_equipment.h) keeps third-slot Nitro and Jump Jets codes at 0 and 1 for historical replay. Charge counters, prices, effects, AI and dashboard icons follow the item. The password still carries three tiers by button.

Only shared settings inherit the new Family Dirt Devil. The server derives a new revision on read for the previous default and tags subsequent saves so hosts can choose oil again. Phase 20 journals keep their recorded kit. Older builds cannot claim a journal with a combination that was unavailable at the time.

Run `node scripts/vehicle-kit-check.mjs` for both browser engines and `node scripts/password12.mjs` for all 1,320 ordered kits. Run `node server/check-family.mjs --worker --race --backup --edited --auto-game --migration=dealer` for the new invitation, Phase 20 encrypted backup, third-seat guest and creator reload on loopback.

## Phase 20 dealer configurations

The Phase 20 Family engine `b612974e` is 393,971 bytes before compression and includes the private soundtrack. The optional [dealer configuration](MOTORSPORT.md#phase-20--dealer-cars) belongs to the rules fingerprint and the native state. The editor, invitation, career and shared settings all use the same five validated rows. Without those rows, earlier journals keep the original loadouts, dealer controls and state format. Phase 18, 19 and soundtrack journals replay on the primary engine. Use `node server/check-family.mjs --worker --race --backup --edited --auto-game --migration=soundtrack` to check an edited invitation and a recovery from the soundtrack release on loopback. Use `--migration=network` for Phase 19.

## Phase 18 and 19 verification

The Phase 18–19 Family build `b524be0b` was 380,774 bytes before compression. The [adaptive input queue](ROLLBACK18.md) runs in WebAssembly. Recorded inputs keep their existing meaning. A Phase 17 journal can move forward to this release after replay verification. Keep a separate export for moving back. The browser handles [transport recovery](HANDOFF18.md), [network reports and endurance checks](NETWORK18.md), [phone controls](CONTROLS19.md) and [mobile performance checks](MOBILE19.md).

## Phase 17 performance and verification

[Measurements and reproduction steps](PERFORMANCE17.md) cover mobile CPU time, camera buffer reuse, lazy editor loading, audio suspension and warm startup. The Phase 17 Family module was 380,492 bytes before compression. The Phase 14 predecessor was 459,976 bytes. Private data stays separate.

Use disposable sessions and keep all game data local. The offline comparisons check the first native release against its compatible reference and the new release against its immediate predecessor. The grid test compares classic and native track construction, then compares complete races under the same physics rules.

```powershell
python scripts/web.py family
python scripts/family-release.py
python -m unittest scripts.assetlib.test_score15
python -m scripts.assetlib.compare15 --frames 30000
node scripts/phase14.mjs --migration
node scripts/intro12.mjs
node scripts/opening12.mjs
node scripts/options12.mjs
node scripts/password12.mjs
node scripts/versus12.mjs
node scripts/map12.mjs --race
node scripts/flow13.mjs --all
node scripts/race-audio.mjs
node scripts/family-simulation-test.mjs --full-race --objects --auto-gas --verify-audio
node scripts/family-simulation-test.mjs --full-race --two --opponents --verify-audio
node server/cloudflare/family-stage.mjs
node server/cloudflare/family-preflight.mjs
node server/check-family-four.mjs --worker --race --mixed-graphics
node server/check-family.mjs --worker --migration --race --lag --relay --backup
$env:RNR_RACE_PROBE='1'
node --test scripts/rollback-checkpoint.test.mjs
```

Use `--migration=flow`, `--migration=first` and `--migration=previous` for the three later recovery cases. The browser checkpoint suite uses all 26 earlier histories by default. Set `RNR_HISTORY_SHARD=1/4` through `4/4` to split that test, or `skip` to run the short suite. Set `RNR_NATIVE_ONLY=0` only for the older compatibility diagnostic. For test dependencies, see [Family hosting](FAMILY-HOSTING.md#check-the-implementation-locally).

### Device and network checks

Keep a verified recovery path for older careers. Repeat complete races, reconnection and save recovery on physical phones and across real online connections. Test one local driver per phone, including controls, sustained performance and speaker output. Loopback, simulated delay and desktop WebKit cannot establish those results.

## Verify independent races

Build the three targets one at a time with the private library installed. Run the following from the repository root.

```powershell
python -X utf8 scripts/web.py family
python -X utf8 scripts/web.py build
python -X utf8 scripts/web.py physics-native
node scripts/grid10.mjs
node scripts/race10.mjs --all
node scripts/local-race10.mjs
node scripts/career10.mjs
node scripts/race-audio.mjs
node scripts/auto-gas.mjs --independent
node scripts/family-simulation-test.mjs --full-race --objects --auto-gas --verify-audio
node scripts/family-simulation-test.mjs --full-race --tour --switchback --verify-audio
node scripts/family-simulation-test.mjs --full-race --championship --opponents --verify-audio
```

The grid check covers four start directions, the HUD, item pairs, effects and rewind. The full race check runs 36 stock and four additional layouts with each human count, verifies that the CPU instruction count stays fixed throughout active racing, then checks the handoff and podium. Use `--shard=1/4` through `--shard=4/4` for parallel runs. The local worker check covers Versus, quicksave recovery and pause ownership. The career check replays two consecutive races across a mid-race migration and verifies both extra drivers' records. It restores a second finish after all four drivers retire and checks that the extra seats receive placement points without prize money or a podium streak. The multiplayer tests compare workers under simulated packet loss, delay and seat changes.

## Verify race simulation

The following historical diagnostics intentionally exercise the compatibility path. Use them to check input journals and the earlier native models. The independent race tests above cover new gameplay.

With the private game library installed, run the following from the repository root.

```powershell
python -B scripts/web.py family
python -B scripts/web.py physics
python -B scripts/web.py physics-native
node scripts/physics-parity.mjs --tracks --long --races
node scripts/physics-parity.mjs --bot-tracks
node scripts/physics-parity.mjs --native --tracks --long --races
node scripts/physics-parity.mjs --native --bot-tracks
node scripts/physics-parity.mjs --all-races --both
node scripts/opponent-races.mjs --all
node scripts/auto-gas.mjs --physics-native
node scripts/jet-shortcuts.mjs --physics-native
python -B scripts/dev.py test
```

[The comparison](../scripts/physics-parity.mjs) checks the Family release against the read-only reference by default. Use `--native` to compare the diagnostic native build with that reference and run 40 deliberate input changes in an isolated module. Each change must alter the expected outcome and disappear on restore.

Both comparisons check stereo samples and rollback state byte for byte at each tick. They cover speed settings, tuned extra seats, signed velocity boundaries, recovery and slopes. [Contact fixtures](../scripts/physics-contact-cases.mjs) include near misses, unequal masses, fatal hits, a four-car pileup, wall and jump thresholds, and the landing exception on tile 23. The harness discards a different input history and replays 12 ticks across a head-on collision, rebound, hard landing and fall.

[Terrain fixtures](../scripts/physics-terrain-cases.mjs) sample all 192 positions along each diagonal, off-course coordinates, takeoff thresholds, gravity, fractional carries and borrows, and a flight through touchdown. Independent rewinds cover a slope, launch and midair checkpoint. Three native input changes move the road lookup back one segment, cancel the initial climb and suppress a natural takeoff.

[Bot fixtures](../scripts/physics-bot-cases.mjs) cover all 32 headings, recovery timers, target order, random draws and boost lookahead. [Navigation fixtures](../scripts/physics-navigation-cases.mjs) switch between two, three and four human drivers, predict an incorrect seat assignment and replay the corrected inputs. Six native input changes exercise the pedals, target eligibility, boost path, steering, heading and crossing exit.

[Progress fixtures](../scripts/physics-progress-cases.mjs) cover marker order, duplicate credit, line edges, ties, simultaneous finishes and missing podium places. They also retire both players through the pause menu. Nine isolated input changes force different outcomes for a checkpoint, a reverse marker, a crossing, a lap count, a live rank, a finish rank, a vacant podium place, the decision to wait for another driver and the countdown.

[Effect fixtures](../scripts/physics-effects-cases.mjs) isolate all four pickup owners, check replacement and expiry of messages, and compare camera pixels, HD maps, lights, sprites and HUD data at selected frames. They replay rewards, a fatal collision, terrain and object impacts, a fall and both recovery paths. Six deliberate changes veto a pickup, override repair health, reduce collision damage, veto a wreck, change respawn health and delay recovery.

[Object fixtures](../scripts/physics-object-cases.mjs) cover simultaneous launches, both capacity limits, first-free allocation, slot reuse, smoke, boost trails, exact contact edges, retargeting, splits and bounce timing. Eight deliberate changes affect horizontal motion, altitude, a hit, the chosen driver, expiry, a flash frame, the launch position and the center of an impact. Selected frames also compare the full rendered view.

With `--races`, a separate pair of engines loads an edited armor table, two Fleet assignments and custom drivers. The test removes a road cell under all four cars and checks their staggered returns. It also compares 96 combinations of driver seat, armor level, ability and event, including replay across each cash pickup, repair or respawn.

- `--all-races` compares complete races on the 36 originals, Switchback and Skyline. It checks every tick's stereo output and full rollback slot. It also tests corrections at lap changes and at the podium. The two test drivers start with level-three engines and suspension on 25, 27 and 36 for the double jumps. After the grid, only controller inputs drive them. Add `--both` for the native diagnostic and Family release together, or `--reference=DIR` to include a preserved release. Use `--shard=1/6` through `--shard=6/6` to partition the work.
- [Opponent races](../scripts/opponent-races.mjs) parks the human cars so both bots have time to finish. It checks every lap and gate count, replays a changed prediction and verifies human ownership. On tracks 4 and 13 it also requires a pursuing computer car to move from behind to at least 16 units ahead while both keep moving on the same straight. The full sweep adds Solar Bend and a 64-cell route to the 38 courses. The same shard syntax works here.
- `--tracks` samples all 36 original layouts, Switchback 37 and Skyline. It also compares 2,178 one-tick cases across 18 road cell types using temporary in-memory changes.
- `--bot-tracks` samples the same 38 layouts with two controller inputs and two bots for 420 ticks each, then replays a 12-tick window.
- `--long` extends a two-player, two-bot race segment to 5,400 ticks.
- `--races` uses [controller inputs](../scripts/fixtures/race-pads.mjs) to complete five multiplayer races. It checks lap transitions, gate counts, finish order and podium reload. In the two-player race on track 1 the podium appears with the last bot one gate short. The harness replays 12 ticks across each lap transition and podium, including correction of a deliberately wrong input history. A [solo replay](../scripts/fixtures/switchback-solo.mjs) then runs one lap of Switchback against three bots.

The [jet shortcut test](../scripts/jet-shortcuts.mjs) checks landings, checkpoint limits and lap credit with two cars. It reloads a midair snapshot and repeats the landing from a rollback slot.

The [network simulation](../scripts/family-simulation-test.mjs) exercises the browser rollback timeline with delayed, dropped and duplicated packets, a pause, a journal replay and a change of seats. Network delivery is simulated locally. A full race waits for a shared checkpoint after the podium appears. Each peer replays the agreed input history from the player count screen, checks the podium hash and leaves the results screen to verify awards.

Use `--opponents` on a current build to exercise driving profiles during rollback, seat changes, journal replay and prize settlement. Add `--objects` to any full-race command below to send staggered item and boost presses from each human seat. With `--physics-native`, this mode requires actual launches, movement, collision scans, releases and direct scheduler updates during the race.

For a release comparison, preserve the previous verified Family pair (`rnr.js` and `rnr.wasm`) in a private directory before rebuilding. Pass that directory as `--reference` to run the previous build as the second peer and as an independent check of rollback bytes and corrected audio. The measured peer uses the current Family build. Use `--physics-native` for the measured peer's diagnostic counters or `--verify-audio` to check audio with all instances on the current release.

```powershell
node scripts/family-simulation-test.mjs --reference .cache/phase8/8e-release --full-race --tour --auto-gas
node scripts/family-simulation-test.mjs --physics-native --full-race --auto-gas
node scripts/family-simulation-test.mjs --physics-native --full-race --two --switchback --auto-gas
node scripts/family-simulation-test.mjs --physics-native --full-race --three --championship
node scripts/family-simulation-test.mjs --physics-native --full-race --tour --auto-gas
```

## Resuming a career

Phase 10 records the length of the original history in `legacyTicks`. For a supported earlier build the entire saved journal is the legacy prefix. Replay splits a run at that exact boundary, even if the buttons stay held. Any race already underway finishes on its original engine. The next grid uses the independent one. The boundary survives export, import, guest alignment and local checkpoint recovery. New careers start with a zero prefix.

Phase 11A adds `menuTicks` for the part of the journal recorded with the older selector. A Phase 10 career can already include both race engines, so it keeps its own `legacyTicks` and uses the full saved length for `menuTicks`. New careers start with both values at zero. The worker checks that the race cutoff falls at or before the menu cutoff and that neither exceeds the journal. Both values travel with backups and guest synchronization and identify the local cache entry.

Phase 11B adds `shopTicks` for the original shop controls. A Phase 11A save retains both earlier cutoffs and uses the whole recorded length for `shopTicks`. New careers use zero for all three. The worker enforces `legacyTicks <= menuTicks <= shopTicks <= ticks` on replay. A visit already open at the boundary finishes on its original engine. The next new visit can use the WebAssembly shop. The three cutoffs travel with exports and guest synchronization and identify the device cache entry.

Phase 11C adds `resultsTicks`. A Phase 11B save uses its recorded length for that cutoff. New games start at zero. Replay requires `legacyTicks <= menuTicks <= shopTicks <= resultsTicks <= ticks`. Each grid keeps the driving and finish rules it started with. An open results screen finishes on its original engine. A later garage visit can use the native shop. The four cutoffs follow the career through export, import, guest replay and encrypted checkpoint recovery.

Phase 11D adds `reviewTicks`. A Phase 11C journal keeps its earlier cutoffs and replays the original review logic through the last recorded tick. A review already in progress finishes on that engine. A new career starts with all cutoffs at zero. The creator and guests enforce `legacyTicks <= menuTicks <= shopTicks <= resultsTicks <= reviewTicks <= ticks`. The checkpoint cache key includes the new cutoff.

The [announcer](../game/frontend/web/rnr_callouts.c) gets the knockout owner from the same [event](../game/runtime/rnr_events10.c) that awards the $1,000 bonus. The voice queue affects the session hash, so `calloutTicks` preserves the old firing calls through the last recorded tick of an older career. Replay requires `reviewTicks <= calloutTicks <= ticks`. New careers start at zero. A sentence already playing at the save boundary can finish after the player resumes.

Two flags preserve choices made before the first input in a Family journal. The cached player count, backup, device checkpoint and guest alignment must all agree on them, even at tick zero.

| Career origin | `legacyOpening` | `legacyFlow` | Starting path |
| --- | --- | --- | --- |
| Through 11D | true | true | Earlier intro, opening and scene changes |
| 12A | false | true | Earlier intro and scene changes with the native opening |
| Fresh 12B through 14 | false | false | Native from power-on |

A positive `calloutTicks` requires the earlier opening. A migrated career retains its original flags when saved again. A cold replay rebuilds a historical title separately from the current cached title. This lets one worker alternate between new and migrated careers. The migration tests cover the same 4,860 inputs on 11D and 12A, where a change to the speech queue produces different valid hashes.

Full checkpoints use versions 4 and 5 for active races, 6 and 7 for driver cards, 8 and 9 for shop visits, 10 and 11 for the podium, 12 and 13 for reviews, launches and the Hall of Heroes, and 14 and 15 for the opening. The higher version in each pair is reserved for custom competitions. The scenes share one trailer. The new scene controller, options, password and Versus records fit in the existing full checkpoint. Query the engine for the compact race slot size. The previous version 2 and 3 records remain readable. Restoring an active checkpoint rebuilds its course from local data and discards the cached view.

The Phase 9 build also verifies a 5,760-tick Phase 8E journal. Earlier saves keep their original driver behavior. A journal claiming to include custom profiles on a build that predates them is rejected.

The 8E migration includes a 5,640-tick [8C/D career](../scripts/rollback-checkpoint.test.mjs) with a custom driver. P1 and P2 retired through the pause menu, leaving P3 and P4 on the track. The browser must reconstruct the saved hash, continue beyond that tick, export and reload the new progress, and let a guest reconstruct the same original result.

For the earlier family builds listed in `canResume` in [storage.js](../web/family/storage.js), each browser replays the original history from the beginning and verifies its old hash before adopting the current build. The two earliest versions use the legacy career hash. Phase 1, Phase 2, the hero display update and Phase 3 use the same native session hash. A mismatch blocks the resume. The earlier stock build cannot supply custom drivers. Old encrypted checkpoints are cache misses. To support another build, compare the complete journal and the original hashes, register the verified build pair and rerun the migration tests.

The portable save contains settings, a validated controller history and an agreed hash. A joining device reconstructs the game by replaying the history. A long career can take time to restore on another device. A live worker can resume from a recent matching point. A repair requested after a disagreement bypasses these shortcuts.

The creator's browser can retain **two encrypted local checkpoints** in the separate `rnr-family-resume` IndexedDB database. Only an agreed boundary with a matching local slot is eligible. The cache uses AES-GCM with a non-exportable browser key. Its authentication data binds the build, rules, seat count, exact input history, legacy boundary, tick and agreed hash. On reload, the worker verifies the record before passing it to the native reader, checks the restored game hash and falls back to a full input replay on failure. The cache can be unavailable or evicted without losing a portable save.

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
node server/check-family-four.mjs --race --mixed-graphics --tour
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

On the Phase 18 build `b524be0b`, Chromium and Windows WebKit each passed all 26 historical career fixtures. Both probes produced final race hash `4146551601`, stereo SHA-256 `4c0c36f1da03b5a59372f2f65c0b08c9e7ecb8ce2bd72bc1c9eb31d4be207425` and state SHA-256 `0473f040aa13bb8b04f05569098e0b90d5ffe1dc9bcdd7994261421b872b01fd`.
