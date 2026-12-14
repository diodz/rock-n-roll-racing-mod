# Family browser runtime

See [Family hosting](FAMILY-HOSTING.md) for setup, local testing and invitations. The family build runs a complete simulation per device. A device with several local seats runs one simulation and draws several cameras.

## Build and first run

`python scripts/web.py family` builds only the Emscripten `rnr_family` target. Its two files are `.local/family/rnr.js` and `.local/family/rnr.wasm`. Building this target requires no game data. It leaves the embedded launcher, its title snapshot and the existing browser build alone.

Each participating browser imports and verifies its own 1 MiB USA image. The worker copies the bytes into a temporary allocation and calls `_rnr_boot_from_bytes`. The core checks the SHA-256 digest again and keeps its own copy. The worker frees the temporary allocation immediately.

When a browser first sees a new build it runs a stock four-driver race from power-on. The worker plays through the menus and grid, then measures 72 rendered ticks and 72 replay ticks in 18 groups. Each group restores the same starting point, repeats four frames and compares stereo audio bytes and ending state. A successful test requires all three timing thresholds.

| Measure | Percentile | Limit |
| --- | --- | --- |
| Normal tick including capture | 95th | 10 ms |
| Replay tick including capture | 95th | 5 ms |
| Restore and replay four ticks | 90th | 22 ms |

A slow result retries the timed part once. A mismatch in audio or game state fails immediately. These thresholds leave time for the user interface and cameras on a normal 16.64 ms tick. They measure local simulation only. Browser compositing, handheld thermal throttling, physical controllers, sound playback and network conditions need separate tests.

## Rollback

The worker stores controller masks and press edges for each seat. A late input can trigger a local rewind. The native state includes the CPU, scheduler, RAM, PPU registers and video memory, sound processors, extra drivers, input latches, menu banks, bonuses, counters and active pickup feedback. The worker separately preserves JavaScript career and menu state. The local ring uses 16 history slots and four extra slots for the title, player selection and two recent synchronization points. In the initial build each slot is 384,584 bytes, about 7.34 MiB for all 20. Always use the value returned by `_rnr_state_size()`.

| Worker call | Contract |
| --- | --- |
| `_rnr_state_write(ptr, size)` | Save at a completed tick after audio has been drained. Use an 8-byte aligned WASM allocation and the exact slot size. |
| `_rnr_state_read(ptr, size)` | Restore a local slot. Returns zero for incompatible or damaged data. Pointers are cleared on capture and rebound to the local instance. |
| `_rnr_state_hash() >>> 0` | Calculate the native divergence check. The worker adds the JavaScript game state. This check has no authentication role. |
| `_rnr_step_replay(p1, p2)` | Simulate a frame without producing pixels. Set P3 and P4 with `_rnr_drivers` first, exactly as for a normal step. Drain the audio on every frame. |

Replay still evaluates sprite overflow flags, CPU timing, port accesses and audio. The family build combines short bus intervals only between observable events. The audio processor catches up on every CPU or DMA audio port access, at the completed frame and at regular intervals in between. The last displayed frame and audio output queue are excluded from the rollback slots. Use a normal step before presenting native menu pixels after a rewind.

## Resuming a career

The portable save contains settings, a validated controller history and an agreed hash. A joining device reconstructs the game by replaying the history. A long career can take time to restore on another device. A live worker can resume from a recent matching point. A repair requested after a disagreement bypasses these shortcuts.

The creator's browser can retain **two encrypted local checkpoints** in the separate `rnr-family-resume` IndexedDB database. Only an agreed boundary with a matching local slot is eligible. The cache uses AES-GCM with a non-exportable browser key. Its authentication data binds the build, rules, seat count, exact input history, tick and agreed hash. On reload, the worker verifies the record before passing it to the native reader, checks the restored game hash and falls back to a full input replay on failure. The cache can be unavailable or evicted without losing a portable save.

Guest sessions do not write these records. The cache never travels in room messages or career exports. Deleting the local game or a saved career clears the disposable cache. Clearing site data can also remove the actual game, careers and device registration. Export a career backup first.

## Reproduce locally

The checks below use a locally verified USA image at `.local/rom/Rock n' Roll Racing (USA).sfc`. The optional private comparison also uses an existing embedded build. The checkpoint check requires Playwright and Chromium discoverable by Node. It intercepts all requests on a disposable origin.

```powershell
python scripts/web.py family
node --test scripts/rollback-qualification.test.mjs
node scripts/rollback-bench.mjs
node scripts/rollback-bench.mjs --compare-private
node --test scripts/rollback-checkpoint.test.mjs
python scripts/dev.py test
```

The benchmark creates two modules at different heap offsets, compares state bytes, invalidates predictions and corrects them at depths of 2–12 ticks for two, three and four seats. The optional comparison additionally checks every tested four-player picture, audio chunk and WRAM byte against the private build. Keep snapshots, cache records, private game data and generated binaries out of version control.

For a cross-browser comparison, set `RNR_RACE_PROBE=1` and run the checkpoint test twice. Run once in Chromium and again with `RNR_WEBKIT` set to the path of Playwright's WebKit executable. Compare the printed digests of 90 state checks and 5,400 frames of stereo PCM, plus the final race hash after rewinding 12 frames. Desktop WebKit provides a second JavaScript engine for testing. Physical phones still need their own performance and controller tests.
