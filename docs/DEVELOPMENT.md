# Development notes

## Source map

| Location | Purpose |
| --- | --- |
| `scripts/dev.py`, `scripts/web.py` | Windows and WebAssembly build, test and launch commands |
| `scripts/assets.py`, `scripts/assetlib/` | [Local asset tools](ASSETS.md), explorer, file formats and verification |
| `game/runtime/rnr_assets.c` | Validate and apply asset packs to the Windows and browser cores |
| `scripts/assetlib/gameplay.py`, `scripts/assetlib/explorer/editor.js`, `game/runtime/rnr_gameplay.c` | Gameplay fields, local presets, editor, shared economy and race settings |
| `game/frontend/web/rnr_web.c` | Emscripten entry points for the shared game core |
| `web/app.js`, `web/players.js`, `web/input.js` | Browser UI, seat assignment, keyboard, gamepads and IndexedDB quick save |
| `game/frontend/web/rnr_views.c`, `rnr_raster.c`, `rnr_hud.c`, `rnr_light.c` | WebAssembly race cameras, terrain, sprites, minimap, pickup indicators and lighting commands |
| `web/race-views.js`, `web/remaster.js` | Transfer the selected views to the browser and composite the HD artwork on the GPU |
| `game/frontend/web/rnr_session.c`, `game/runtime/rnr_mods.c` | Shared local and family ticks, seat selection, original menu turns, profile switching, race hooks and checkpoints |
| `game/runtime/rnr_career.c` | Extra drivers, purchases, late-join shops, prizes and progression |
| `game/runtime/rnr_vehicle.c`, `game/frontend/web/rnr_physics_check.c` | Vehicle motion and the [Phase 8A experimental builds](FAMILY-RUNTIME.md#phase-8a-vehicle-movement) |
| `game/runtime/rnr_pair.c`, `game/runtime/rnr_wall.c`, `game/frontend/web/rnr_contact.c` | [Phase 8B contacts](FAMILY-RUNTIME.md#phase-8b-contacts), including vehicle impacts, track edges and hard landings |
| `game/runtime/rnr_terrain.c`, `game/runtime/rnr_air.c`, `game/frontend/web/rnr_elevation.c` | [Phase 8C terrain and jumps](FAMILY-RUNTIME.md#phase-8c-terrain-and-jumps) in Family |
| `game/runtime/rnr_navigation.c`, `game/runtime/rnr_bot.c`, `game/runtime/rnr_rival.c` | [Phase 8D opponent driving and targeting](FAMILY-RUNTIME.md#phase-8d-opponent-driving-and-targeting) in Family |
| `game/runtime/rnr_lap.c`, `game/runtime/rnr_standings.c`, `game/runtime/rnr_finish.c` | [Phase 8E race progress and results](FAMILY-RUNTIME.md#phase-8e-race-progress-and-results) in Family |
| `game/runtime/rnr_pickup.c`, `game/runtime/rnr_damage.c`, `game/runtime/rnr_respawn.c` | [Phase 8F pickups, damage and recovery](FAMILY-RUNTIME.md#phase-8f-pickups-damage-and-recovery) in both browser builds |
| `game/runtime/rnr_object_*.c`, `game/frontend/web/rnr_object_*_check.c`, `game/runtime/v10_2_machine.c` | [Phase 8G race objects](FAMILY-RUNTIME.md#phase-8g-race-objects) in both browser builds |
| `game/runtime/rnr_opponent.c`, `game/frontend/web/rnr_opponent_driver.c`, `scripts/opponent-races.mjs` | [Phase 9 computer drivers](FAMILY-RUNTIME.md#phase-9-computer-drivers), seat selection, navigation, traffic and replay checks |
| `game/runtime/rnr_race.c`, `rnr_motion10.c`, `rnr_events10.c` | [Phase 10 independent races](FAMILY-RUNTIME.md#phase-10-independent-races), fixed tick, movement, events, lap progress and finish order |
| `game/frontend/web/rnr_grid10.c`, `rnr_race_host.c`, `rnr_race_view.c` | Course import, audio cues, camera projection and results handoff |
| `game/runtime/rnr_timeline.c`, `game/frontend/web/rnr_rollback.c` | Family input history, prediction, corrections, pacing, state agreement and replay |
| `web/family/timeline.js`, `web/family/worker.js` | WebRTC packet conversion, browser clock, sound and picture delivery, career journal and local checkpoints |
| `game/frontend/web/rnr_session.c`, `web/new-game.js` | Native menu and session views, browser presentation and legacy save conversion |
| `game/frontend/web/rnr_driver_menu.c`, `rnr_driver_art.c`, `scripts/driver11.mjs` | [Phase 11A driver selection](FAMILY-RUNTIME.md#phase-11a-independent-driver-selection), turn ownership, portrait rendering, HD masks and restore checks |
| `game/frontend/web/rnr_shop.c`, `rnr_shop_art.c`, `rnr_garage_art.c`, `rnr_parts_art.c` | [Phase 11B career shops](FAMILY-RUNTIME.md#phase-11b-independent-career-shops), vehicle purchases, paint, balances, equipment and HD masks |
| `game/runtime/rnr_results.c`, `game/frontend/web/rnr_podium.c`, `rnr_results_art.c` | [Phase 11C race finishes and career results](FAMILY-RUNTIME.md#phase-11c-race-finishes-and-career-results), podium animation, prizes, qualification and promotion |
| `game/frontend/web/rnr_review.c`, `rnr_review_art.c` | [Phase 11D division reviews and planet travel](FAMILY-RUNTIME.md#phase-11d-division-reviews-and-planet-travel), solo decisions, launch and Hall of Heroes |
| `game/frontend/web/rnr_opening.c`, `rnr_opening_art.c` | [Phase 12A title and player setup](FAMILY-RUNTIME.md#phase-12a-title-and-player-setup), main menu, seat selection, difficulty and old career replay |
| `game/frontend/web/rnr_options.c`, `rnr_password.c` | [Phase 12B options and alternate starts](FAMILY-RUNTIME.md#phase-12b-options-and-alternate-starts), sound controls, previews and password entry |
| `game/frontend/web/rnr_versus.c`, `rnr_versus_art.c` | [Phase 12C local Versus](FAMILY-RUNTIME.md#phase-12c-local-versus), shared garage, setup, scoring and rematches |
| `game/frontend/web/rnr_flow.c`, `rnr_intro12.c`, `rnr_grid12.c`, `rnr_map12.c`, `rnr_sprite12.c` | [Phase 12D startup and grid preparation](FAMILY-RUNTIME.md#phase-12d-startup-and-grid-preparation), scene transitions, demo, tracks and drivers |
| `game/frontend/web/rnr_sound.c`, `game/runtime/rnr_audio.cpp`, `scripts/flow13.mjs` | [Phase 13 audio and drawing](FAMILY-RUNTIME.md#phase-13-audio-and-drawing), music, effects, replay and career verification |
| `game/frontend/web/rnr_menu_pixels.h` | Classic color conversion and player count overlay for both browser builds |
| `web/career.js`, `web/pit.js`, `web/showroom.js` | Profile labels, car and part display, podium cards and garage art |
| `web/engine.js`, `web/audio.js` | Simulation worker, graphics transfer and stereo audio worklet |
| `web/display.js`, `web/remaster.js`, `web/race-light.js` | Display filters, visible artwork, race effects and GPU fallback |
| `scripts/assetlib/graphics_pack.py`, `server/graphics.mjs`, `web/graphics-pack.js` | Private PNG authoring, host storage and demand-loaded textures |
| `server/server.mjs` | Loopback host app, private engine and title snapshot, on-demand online play |
| `web/net/rooms.js`, `server/signal.mjs`, `server/cloudflare/` | Legacy WebRTC and signaling test fixtures |
| `web/guest.html`, `web/guest.js`, `web/net/relay.js`, `web/net/stream.js` | Invitation-only guest viewer, encrypted stream and guest controls |
| `server/online.mjs`, `server/tunnel.mjs` | Separate host and guest listeners, temporary Cloudflare service and shutdown |
| `game/runtime/rnr_mods.c` | Career circuit, speed, extra drivers and race completion |
| `game/runtime/rnr_roster.c` | Hero selection, portraits, bonuses, announcer clips, replacement opponents and trophies |
| `game/runtime/rnr_course.h` | Handles the second map marker at `$92:A24C`, missing from the generated course scanner |
| `game/content/`, `scripts/course_catalog.py`, `game/runtime/rnr_content.c` | [Bonus courses](COURSES.md), shared IDs, route previews and WebAssembly course compiler |
| `game/frontend/windows/rnr_launcher_win32.c` | Launcher, menus, keyboard/gamepad polling, frame loop, screenshots |
| `game/frontend/windows/rnr_frontend_settings_win32.c` | Settings and input bindings |
| `game/frontend/windows/rnr_app_core.c` | Native frontend/core interface, ROM identity, frame advance, snapshots |
| `game/frontend/windows/rnr_static_recomp.h` | Public core API and SNES input bit masks |
| `game/frontend/common/rnr_input_latch.c` | Held/pressed input sampling |
| `game/third_party/rnr-gamepad/` | SDL gamepad adapter |
| `game/runtime/v10_2_machine.c` and `.h` | Machine timing, memory, controller ports, frame scheduling |
| `game/runtime/v10_2_renderer.c`, `v10_2_ppu.c` | Graphics |
| `game/runtime/v10_2_audio/` | Audio; retain its Snes9x/byuu notices |
| `game/generated/current/v10_2/scpu/` | Generated native C for the game's CPU code |
| `game/generator/`, `game/analysis/` | Offline source analysis and code generation |
| `game/tests/native/`, frontend `*_test.c` | ROM-free tests and ROM-dependent diagnostic programs |
| `game/docs/` | Upstream reconstruction evidence and milestone notes |

Both browser targets use the same private resource library and compiled instructions. The [Phase 4 audit](ROM-AUDIT.md) compares these paths with an independent cartridge-based reference. The Windows launcher reads the owner's ROM at runtime. Applying an IPS/BPS ROM patch changes its identity and can invalidate the generated code's source-byte and control-flow checks. Change native source deliberately, or regenerate and audit the affected generated code and manifests for a new supported input. Keep cartridge validation enabled.

Generated CPU code uses shared semantic templates and per-address context records. A change to a shared template can affect many game instructions. Keep behavior changes localized and preserve the upstream graph/timing invariants unless that change is intentional. Do not regenerate the whole graph as a routine build step; several upstream scripts are historical and require the original ROM or external research tools.

## Browser startup

The first `python scripts/web.py build` uses the verified USA copy created by [import-rom](../README.md#your-game-copy). When that copy is absent, the builder accepts the pinned `.local/build/game.rnrlib` alone. The build emits the JavaScript wrapper at `web/build/native/rnr.js` and the private WebAssembly engine at `.local/build/native/rnr.wasm`.

The [C entry point](../game/frontend/web/rnr_web.c) uses `#embed` to store the private resource library inside the module. The `rnr_boot()` function initializes the game from this data and returns a pointer to the immutable library. The simulation worker supplies a data-only view to the host's [showroom decoder](../web/showroom.js), which reads the driver portraits and car graphics.

The host browser requests the loader and engine with same-origin POSTs to `/local/loader` and `/local/engine`. Once the build exists, launching, playing and restarting the browser game need no separate `.sfc`. Use `python scripts/web.py open` or **Play in browser.cmd** to reuse the build. The first key press or click may be needed to start browser audio.

For fast startup, the build runs `node scripts/title.mjs` to prepare a private snapshot of the first interactive title frame in `.cache/native-title.scsnap`. When the host requests `POST /local/title`, the server checks the combined SHA-256 of the engine and snapshot against `.cache/native-title.sha256`. The worker installs the rules first. The dedicated WebAssembly entry point accepts only a stock snapshot at frame 1045, on a fresh engine with no replacement media. Normal save loading still requires the matching pack. Restart reuses the title in memory. The player's quicksave stays in IndexedDB.

The command `python scripts/web.py recovery` prepares the older laptop engine at `.local/build/rnr.wasm` with `web/build/rnr.js` and `.cache/title.scsnap`. It is also used by historical diagnostics and the optional asset explorer grid capture. The older save action tries this engine in a separate worker before switching games. The new save key starts with `native15:`. Continuations of historical games use `recovery15:`. Test the transition with `node server/check-recovery.mjs` after building both versions. For new games use `python scripts/web.py test` and `node scripts/rollback-bench.mjs --compare-private` with the Family build.

If the title is missing, stale or invalid, the worker advances all 1,044 ticks, discards the audio and draws only the final frame. The [family build](FAMILY-RUNTIME.md#build-and-first-run) creates a separate title on each device.

The [asset pack launcher](ASSETS.md) opens `/?mods=1`. In that mode the host requests `POST /local/mods`, skips the cached title and installs the pack before advancing the first frame. Nonempty packs get a separate save slot per SHA-256 digest. Reopen the game to pick up new edits.

The server checks the origin of local requests and accepts them only over loopback. Setting `publicOrigin` through `RNR_PUBLIC_ORIGIN` disables the local routes. The guest listener exposes none of them. Remastered can request the private graphics manifest and its active PNGs using the same checks. [Browser graphics](GRAPHICS.md) describes how to test this path. **Never stage or publish the local engine, private library, cartridge, graphics packs or snapshots.** Keep these files outside `web/`, Cloudflare staging directories and shared build artifacts.

## Browser race rendering

Phase 6B lets WebAssembly race cameras supply the picture directly. On a local screen, two or fewer seats in Classic still use the original raster when the course and cars allow it. The browser can request that raster after a tick for a quicksave, a menu transition or a graphics change. See [race graphics](FAMILY-RUNTIME.md#race-graphics) for the timing rules and comparison tests.

The local browser build now runs the same event-based timing code as the family build. It groups CPU and sound work between observable events. Older local saves retain their original checksum when opened. After the next tick, audio synchronization counters can differ from the older engine even with identical sound and gameplay. Online career checksums still require an exact match.

## Multiplayer

The first two drivers use independent masks in `rnr_recomp_advance_two_player`. The shared WebAssembly session routes all four masks, including P3 and P4 during their native shopping turns. Chrome assigns up to four gamepads to local seats and lets the host change the assignments. Windows uses two keyboard latches and SDL controller slots.

### Family rollback

Each device runs one simulation for its local seats. The creator’s browser stores the career. See [Family runtime](FAMILY-RUNTIME.md) for input prediction, rollback and checkpoint recovery, and [Family hosting](FAMILY-HOSTING.md) for the server and relay.

### Laptop streaming

The host laptop runs one simulation and manages setup, invitations, browser pause and the save slot. Solo play stays local. For two to four players, the browser opens **Player setup** between the count and difficulty screens. Every seat defaults to local controls and can accept a guest. The host selects **Continue**, then the device assigned to P1 controls difficulty selection.

Choosing **Online** requests `POST /online/start` from the host on loopback port 8080. The server shares concurrent startup requests and reuses a running helper on port 8091. A helper launched with **Play online.cmd** runs independently of the host server.

Up to four guests can each have a separate one-use invitation, encrypted connection, stream and controller mask through the temporary Cloudflare service. Race cameras follow individual drivers at 256 × 224 or 342 × 224 logical pixels. The host displays the local canvases during a race. With every seat online, it displays P1's full view for spectators. The WebRTC client for this streaming path remains a test fixture. See [online play](NETPLAY.md) for testing, privacy and network setup.

[Gameplay research](GAMEPLAY.md) describes the game hooks. The browser extends the New Game count screen. The native menu loops at $81:ACC2, $81:ACE1 and $81:AD03 repeat the just-completed turn for each extra driver. They temporarily use the second profile and restore P2 before continuing. Local IndexedDB quicksaves store a [native session slot](FAMILY-RUNTIME.md#rollback), a paused picture and the seat count for assignment. Older local saves import the machine snapshot and validate their separate career data and 82-byte menu banks. The next manual save writes version 2. Invitation secrets and connections stay out of saves.

The [15-driver roster](GAMEPLAY.md#choose-a-hero) preserves IDs 0–6, adds planet bosses 7–12 in order, then Rip and Shred at 13–14. Keep `rnr_ability` and `web/career.js` in sync. Only bonus lookups and original passwords need the matching seven-hero ID. Browser saves preserve the selected ID.

## Validation

```powershell
python scripts/dev.py test
python scripts/dev.py verify
python scripts/dev.py smoke
python scripts/web.py test
node scripts/startup-check.mjs
node scripts/web-test.mjs --mods
node scripts/web-test.mjs --four
node scripts/web-test.mjs --menus
node scripts/web-test.mjs --menus --three
node scripts/roster-test.mjs
node scripts/web-test.mjs --menus --voices
npm test --prefix server
node server/check-setup.mjs
node server/check-multiplayer.mjs
```

The standalone vehicle tests run without game data. The two-player scenario requires an imported ROM. Set `RNR_ROM` to an unheadered cartridge to override the CTest input. The verifier checks upstream evidence, and smoke runs 600 headless frames.

`python scripts/web.py test` rebuilds the private engine from the library or the verified import. To run the standard replay against an existing build, use `node scripts/web-test.mjs`. It compares 21 reference pictures, audio and a replay, then checks both players. The `--mods` variant tests the modified race and rejection of invalid settings. Both verify the starting grid, the picture while racing and the instruction count.

`node scripts/startup-check.mjs` compares the full intro, the fallback and the cached title through menu entry with eight custom drivers, edited settings, a fleet and a championship. It checks pixels, stereo audio, state hashes and rejection of incompatible snapshots. It uses the private browser build and writes no saves.

`node server/check-setup.mjs` uses the private browser build and Playwright Chromium. It blocks access to separate library and cartridge files in the test process and checks the title picture, engine retry, reload and audio activation. It also exercises solo play, the multiplayer setup screen for every count, full screen, controller navigation, Back, Retry, and returning to local play. It simulates an unavailable online service on an isolated port and keeps its save in a temporary browser profile.

The `--menus` replays run the native character, dealership and garage turns through two starting grids. They call the WASM module directly and bypass the host's setup panel. A controlled first-place finish for P3 funds an upgrade in the second garage. The `--four` replay checks the fallback garage, cameras, steering, finishes, prizes, equipment, snapshots and CPU handoff. The multiplayer check uses Playwright with synthetic frames. See [repeatable checks](NETPLAY.md#repeatable-checks) for dependencies and optional live tests.

`roster-test.mjs` checks cursor wrap, taken heroes, saves during selection and replacement opponents for one to four players. The `--menus --voices` replay checks all 15 name samples, the follow-up phrase and distinct stereo output against a muted-announcer replay.

Historical Python tests under `game/tests/unit/` are separate from CTest. Many require the ROM or external reference tools.

The source revision is pinned in `upstream.json`. Windows line-ending conversion changed the original archive export. After restoring LF, all 446 files matched the pinned Git blobs and the production verifier passed. For future imports, use `git -c core.autocrlf=false archive` and compare the export against Git objects before making changes. Keep imported notices with the source and review applicable licenses before sharing source changes.

The repository excludes upstream workflows and two optional audio analysis outputs. The initial audio RAM image contains cartridge data. Neither the image nor its mask is needed to build or play. If you run `game/analysis/v10_2_smp_rediscovery.py` with your own ROM, keep the generated `rnr_v10_2_initial_aram*.bin` files local.

## Sources checked during setup

- [Community static recompilation and build instructions](https://github.com/Junior-Jones/Rock-N-Roll-Racing-SNES-Static-Recomp/blob/4f4a9a62cecd349ae7acdce8c4b75532f3733ca3/README.txt).
- [Digital Eclipse's official Blizzard Arcade Collection description](https://www.digitaleclipse.com/games/blizzard), documenting the Definitive Edition's use of original source and its enhanced features.
- [Blizzard's release announcement](https://investor.activision.com/node/33956/pdf), identifying the enhanced four-player mode as local multiplayer.
