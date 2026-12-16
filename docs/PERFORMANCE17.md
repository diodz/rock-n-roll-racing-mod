# Phase 17 performance checks

The Family browser runs one simulation per device. A phone prepares a single widescreen camera even in a four-driver room. A computer with several local seats prepares one camera per seat. All timing results below are local tests.

## Browser and worker

The renderer sends the previous camera's pixels back to the worker once a replacement is on screen. The newest pixels remain available for the 2D fallback if WebGL is lost. A dropped frame can go straight back. Menu pixels and HD maps return after their synchronous copies. The worker keeps up to 12 spare buffers per renderer, each at most 342 × 224 × 4 bytes, or 3.51 MiB total. It matches exact byte lengths, including variable lighting commands, and never transfers the WebAssembly heap.

The [transfer test](../scripts/race-transfer.test.mjs) plays the same inputs twice from the same four-driver starting grid, once without returning storage and once with immediate acknowledgments. It checks every camera and packed map, including light data, and the final game hash. For each case, at least 75% of the previously required new buffer bytes must be eliminated. This measures fresh backing storage requested by the renderer. Total bytes copied into a frame are unchanged.

| HD workload at 60 Hz | Fresh storage before | Fresh storage with reuse | New buffers before and after |
| --- | ---: | ---: | ---: |
| One screen, 600 frames | 27.59 MB/s | 0.86 MB/s | 1,200 → 54 |
| Four local screens, 150 frames | 110.37 MB/s | 9.27 MB/s | 1,200 → 143 |

These A/B tests used the same `ad376f74` WebAssembly build on both sides to isolate the JavaScript changes. In two desktop Node runs the median cost of preparing and transferring a single camera with structured cloning fell from 0.256–0.277 ms to 0.179–0.202 ms. Four cameras took 0.986–1.007 ms before and 0.655–0.737 ms after. Those timings exclude simulation, hashing, GPU rendering and browser scheduling.

The new `bd741b6f` engine passed the same transfer and determinism checks. For this build the one-screen result was 27.59 → 0.92 MB/s and the four-screen result was 110.36 → 8.04 MB/s.

## Physical phone

The attached Android 16 phone (`kansas`, ARM64) ran [mobile-bench.mjs](../scripts/mobile-bench.mjs) in Node 22.24.0 with its screen asleep and USB power connected. Each test rendered one HD widescreen view of a four-car race for two paced 600-frame rounds. The verified library arrived through standard input. The temporary test runtime and both module pairs were removed afterward.

| WebAssembly and buffer policy | Mean frame work | Median | 95th percentile | Frames over 16.64 ms | Four-tick correction p90 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Previous `4aac47b2`, fresh | 5.967 ms | 6.180 ms | 6.917 ms | 1 / 1,200 | 1.440 ms |
| New `bd741b6f`, fresh | 3.764 ms | 3.566 ms | 5.205 ms | 0 / 1,200 | 1.213 ms |
| New `bd741b6f`, reuse | 3.198 ms | 2.812 ms | 5.560 ms | 0 / 1,200 | 0.819 ms |

All six rounds held 60.09–60.10 simulation ticks/s with matching camera and stereo SHA-256 digests. The new snapshot format cut each rewind slot from 121,360 to 4,088 bytes and a full checkpoint from 386,984 to 269,712 bytes. Each build reproduced its own state hashes across repeated rounds.

Reuse reduced median frame work. The fresh-buffer run on the new engine had a lower 95th percentile than the reuse run. The four-tick times come from a separate qualification check before each run, where the same inputs are replayed and camera buffers are unused. All passed on the first attempt within the 22 ms qualification limit. These tests measure CPU work for simulation, rewind storage, audio and camera preparation. They exclude browser rendering, network delay, touch input and speaker playback. Power draw and battery life remain unmeasured.

## Loading and background work

* The site loads the driver, track and vehicle editors on the first editor request. A cold loopback Chrome visit to the invitation page loaded 32 JavaScript modules instead of 40. Decoded script size fell from 377,117 to 277,928 bytes in the paired test.
* Previously qualified browsers overlap their own encrypted title read with the private engine download. A cached title applies only if the actual build hash matches. The invitation preview still waits for Join before requesting private game data.
* Roster validation checks canonical media encoding, sizes and every voice block before packing. Two Chrome runs with eight synthetic drivers at maximum portrait and voice sizes gave median validation times of 5.94–6.27 ms before and 0.22–0.24 ms after. Packing took 11.93–12.17 ms before and 0.76 ms after. Each median covers 41 calls after four warmups. The packed bytes had the same SHA-256 digest.
* The worker keeps the mixer synchronized while muted but skips copying unheard audio. After 750 ms of silence the audio context sleeps. Unmuting attaches a new stream. The browser check observes the title advance at least 12 frames while the audio clock stays still. Hidden and paused checks measure screen callbacks, controller polls, game frames and the audio clock.
* Readiness polling stops while playing or hidden and restarts on pause or recovery. Live network traffic and the connection heartbeat continue independently. Input and diagnostics share a decoded packet after checking current room membership and version. Statistics update the DOM only when the panel is visible.

## Integration results

On `bd741b6f`, four Chrome profiles raced with independent graphics settings. After the fourth player disconnected, a replacement joined and all four agreed at tick 1,800. Diagnostics showed all six direct links and zero mismatches. In a second Tour race, forcing WebGL context loss on player three exposed the current 2D picture. The HD view recovered, and replacing player four still succeeded.

The [checkpoint tests](../scripts/rollback-checkpoint.test.mjs) in Chromium and desktop WebKit agreed on 5,400 frames of stereo samples, 90 periodic state hashes and the final hash of 4,146,551,601 after a 12-frame rewind. Both passed the short checkpoint suite, including encrypted recovery, rejected engine substitutions and build switches. The separate 26-history group is excluded by `RNR_HISTORY_SHARD=skip`. Desktop WebKit exercises a second JavaScript engine. Physical iPhone performance remains unmeasured here.

## Repeating the checks

Build the local Family target and prepare the [private Family test site](FAMILY-HOSTING.md) first. Use a disposable local Worker and browser profiles for the integration runs. The phone benchmark accepts the verified library via standard input with `--stdin`. The optional `--recycle` flag models a prompt display acknowledgment and keeps one previous camera alive.

```powershell
node --test scripts/race-transfer.test.mjs server/family-session.test.mjs
node scripts/mobile-bench.mjs --reference .local/native-only/previous --rounds 2
node scripts/mobile-bench.mjs --reference .local/family --rounds 2
node scripts/mobile-bench.mjs --reference .local/family --rounds 2 --recycle
node server/cloudflare/family-idle-check.mjs
node server/cloudflare/family-audio-check.mjs
node server/cloudflare/family-editor-check.mjs
node server/check-family-four.mjs --worker --race --mixed-graphics
node server/check-family.mjs --worker --library --relay --lag --race --backup --migration
```
