# Phase 19 · One driver per phone

Use [phone controls](CONTROLS19.md) for touch steering, controller reconnection and fullscreen. Keep one local seat on each phone. Other drivers can use another phone or computer. Every screen simulates the full race and displays its own view.

## Choose picture speed

**Settings → Battery saver** starts off. Find the same switch in **Network** or **Performance** when playing sideways. Turn it on to draw every second race picture, roughly 30 fps. The worker skips camera preparation for the omitted pictures. Controls, audio, the simulation and network packets continue at their normal rate. Menus retain their usual picture rate. Changes take effect during the race, stay local to the browser and leave other players' settings alone.

There is a tradeoff. Drawing less often reduces camera work and can add up to one tick before you see an input. Actual battery life depends on the device. If the speed check fails, switch to a faster device. The game still runs locally with rollback.

## Measure battery use

1. Start a solo race or join an online room as one driver. Unplug, choose a fixed brightness, and keep the connection, volume, circuit, graphics and controller the same for both runs.
2. Choose **Performance** in solo play or **Network** in a room. Open **Battery check**, enter the phone's battery percentage and tap **Start check**. A new room, reload or new page clears the reading.
3. Drive for at least 30 minutes. Finish in the same panel with the current percentage. **Download report** includes both readings, elapsed time, approximate driving time and time driving with Battery saver. Download before closing the session. Battery readings stay on this device.
4. Allow the phone to return to a comparable temperature. Repeat for the same duration with Battery saver changed. Reverse the order on a second pair of runs. Compare percentage points per hour only for runs with similar driving time. Avoid conclusions from a one-point difference.
5. For sustained play, drive over a full hour. Check **Since joining** for response time, gaps and reconnections. Inspect the last few 30-second windows for falling simulation speed. Keep results separate by phone and browser.

**Battery check** keeps the raw readings and shows an approximate hourly rate when it has at least 30 minutes of driving, at least 80% of elapsed time spent racing, one Battery saver setting throughout driving and a drop of at least two percentage points. These cutoffs help screen out short or interrupted checks. The estimate divides the drop by elapsed hours, including menu time. It describes this session only. A phone connected to a charger or a phone with changing screen brightness can give misleading results. During a check, reopen the panel to see how much driving time has accumulated.

On real hardware, also test Android Chrome and iPhone Safari with a paired Xbox controller. Press a button, steer, hold **A** to coast, use **L3**, disconnect, steer by touch, reconnect and check that the overlay hides again. Test portrait and landscape, fullscreen, locking and returning, and [recovery during a Wi-Fi to cellular switch](HANDOFF18.md). A page hidden by the operating system can require an explicit **Resume**.

## Reproduce the development checks

Use the verified Family build and the [local browser dependencies](FAMILY-HOSTING.md). The worker benchmark runs against a private local library. With `--stdin` it reads the verified library from standard input. Keep it on the test device only for the duration of the check.

```powershell
node --test scripts/race-transfer.test.mjs scripts/audio-worklet.test.mjs server/input.test.mjs server/family-report.test.mjs
node server/check-family-controls.mjs
node server/cloudflare/family-stage.mjs
node server/cloudflare/family-audio-check.mjs
node scripts/mobile-bench.mjs --rounds 6 --opponents --recycle
node scripts/mobile-bench.mjs --rounds 6 --opponents --recycle --saver
```

The race transfer test compared all 300 state hashes and stereo blocks across 300 normal and 150 Battery saver pictures. The online browser test measured 75 then 150 pictures over matching 150-tick intervals with continuous simulation at roughly 60 Hz. The phone browser profiles passed report validation, reopening a battery check, finishing, clearing and comparing two reports at 320 pixels wide. Chrome also verified both JSON downloads.

A forced interruption on Chrome verified that **Performance** records a solo audio buffer running out before the next report update. The audio check also verified stereo output through both the direct worklet port and the main-thread fallback. These measurements cover digital playback. They cannot establish speaker quality or Bluetooth transport delay.

## Moto G 2025 on USB

The local worker used one camera and four simulated cars. Each build completed 1,800 normal ticks within budget. The earlier build and `b524be0b` matched on inputs, final state, stereo samples and pictures. All 60 forced corrections reproduced clean state and sound on each build. The median four-tick correction took 0.122 ms on both. The 95th percentile measured 0.271 ms on Phase 17 and 0.199 ms on Phase 18.

The second test alternated saver, full, full, saver in four runs of 3,600 ticks. Each held about 60.09 Hz with zero over-budget ticks. All matched the final hash 2,893,495,774 and the stereo digest. The average camera payload fell from approximately 459,783 to 229,824 bytes per simulation tick. Mean active CPU time was 3.60 and 4.11 ms in full mode and 4.50 and 4.46 ms with Battery saver. These runs did not demonstrate a CPU time saving. No battery-life estimate follows from these numbers.

### One-hour browser run

A disposable app on the physical Android 16 phone loaded the game in the installed Chromium 148 WebView over USB. The app allowed only the local test origin. The test steered one driver by touch in landscape and advanced menus. The page stayed visible for the full hour and produced 147,115 race pictures. Battery saver was enabled during the middle 30 minutes. Worker updates averaged 60.10 Hz during driving in each mode. Of the 3,566 updates, 3,306 reported active driving. The other updates include menus and results.

| Picture mode | Driving samples | Lowest simulation rate | Samples below 55 Hz |
| --- | ---: | ---: | ---: |
| Full | 1,532 | 59.4 Hz | 0 |
| Battery saver | 1,774 | 59.6 Hz | 0 |

All 147 Android thermal readings reported status 0. Battery temperature ranged from 20 to 23 °C. USB supplied power and all readings showed 100% charge. This run measures sustained simulation and temperature. It predates the solo audio counter fix.

In a separate 90-second solo run on the phone with the updated counter, the audio worklet recorded zero buffer underruns. Deliberately stopping the audio feed afterward caused one underrun, which also appeared in Performance. The audio clock resumed after closing the panel. The normal run included turning Battery saver on and back off. The report showed 42 ms driving p95. These samples start at browser input, so they omit physical controller delay.

### Phone and laptop

During the first USB test the phone had no active network. WebView joined the lobby over USB but produced no WebRTC relay candidate in two attempts. For a separate test, a disposable harness carried input and control packets over local USB WebSockets. Each device ran its own WebAssembly simulation, rendered one camera and checked the other's hashes. This harness is excluded from the game. Its measurements cannot be used for direct-versus-TURN comparisons.

* In 75 seconds of driving, laptop Chrome and the phone each sampled 115 presses. Driving p95 was 44 ms on the laptop and 46 ms on the phone. Both simulated about 60 ticks/s with zero reported mismatches or audio gaps.
* After simulated offline and online events, the creator recorded one automatic resume and 3.27 seconds interrupted. Both screens reached 6,000 confirmed ticks.
* The test exported the laptop's encrypted career, imported it to the phone and resumed with the phone hosting P1 and the laptop driving P2. The final sample showed 6,660 confirmed ticks on the laptop and 6,720 on the phone, one reporting interval apart.
* During the separate [virtual controller checks](CONTROLS19.md), the first test recorded two audio gaps per device while synchronous Android queries blocked the USB bridge. After making the queries asynchronous, one repeat had no audio gaps but a 483 ms laptop frame gap. Another had one audio gap on the guest phone. The game stayed synchronized. These observations do not establish a cause on a real wireless connection.
* During one restore, the Android keyboard covered **Select backup**. Import and export now accept the keyboard’s **Go** or **Enter** key. A follow-up on the same Moto opened the Android document picker from a landscape WebView while the keyboard was visible. Selecting a disposable encrypted career through the system picker restored exactly one entry. The test app restricted file selection to that document. The temporary app, file, directory and USB mappings were removed afterward.
* The final combined run passed both guest and host controller checks, automatic recovery and encrypted import with zero reported mismatches or audio gaps. The laptop recorded one 478 ms frame gap in the segment that included the simulated disconnection. After the test the temporary WebView app, virtual controllers and USB port mappings were removed.

## Moto G 2025 in Jelly over Wi-Fi

The installed Jelly browser on Android 16 used Chromium 148 and one camera. The laptop served the local Family build, game library and lobby over USB. Direct gameplay used WebRTC over local Wi-Fi, verified through WebRTC connection statistics and traffic in both directions. The separate TURN test used a local TCP relay over USB. Its timings apply only to this setup.

The table shows phone measurements up to the first report in each run. Driving p95 measures browser input to a drawn frame during racing. Simulation, drawing and audio totals include setup after the session started. All runs reported zero simulation mismatches.

| Phone role | Route | Driving | Presses | Driving p95 | Simulation | Drawing | Audio underruns |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| P2 guest | Direct | 77 s | 118 | 47 ms | 60.0 Hz | 59.5 fps | 0 |
| P2 guest | Local TURN | 77 s | 121 | 65 ms | 59.9 Hz | 59.7 fps | 2 |
| P1 host | Automatic, direct selected | 78 s | 118 | 63 ms | 60.0 Hz | 59.8 fps | 0 |
| P4 guest, four players | Direct | 81 s | 103 | 71 ms | 60.0 Hz | 59.8 fps | 0 |

For four players, three separate Chrome sessions ran on one laptop. Each browser drew its own camera. All six WebRTC links exchanged input and control messages in both directions. The selected candidate pair's byte count sometimes stayed flat as data channel message counts increased, so the test checked each channel directly. The phone recorded 37 rollbacks, 187 replayed ticks and no frame interval over 50 ms in the sample. The laptop sessions drew 55.0–55.2 fps and each recorded a frame gap of about half a second. After P4 paused and P1 resumed, all four screens advanced to confirmed tick 6,840 with zero audio underruns or mismatches.

With the phone hosting, both browsers chose direct after 12 probes per route. Median round trips were 11.9 ms direct and 25.4 ms through the local relay. Neither route lost a probe. The laptop recorded a frame gap of about half a second in each two-player direct run.

After the first direct sample, switching the phone's Wi-Fi off and back on interrupted play for 6.87 seconds. Both players resumed automatically, advanced another 120 confirmed ticks and continued steering. Each device recorded one additional audio underrun. The USB lobby remained available throughout.

Jelly also passed rotation, fullscreen, simultaneous steering and coasting by touch, pausing and resuming, and toggling Battery saver. Over comparable five-second windows, the worker transferred 152 pictures with Battery saver on and 305 with it off while simulation stayed near 60 Hz. By the end of these extra checks the local TURN session had accumulated four audio underruns per device. The phone-hosted session remained at zero.

A virtual Android controller connected and disconnected twice in each two-player role. Steering, A, L3 and switching back to touch worked on both seats.

The remaining field checks need Android Chrome and iPhone Safari, a physical controller, an unplugged phone and live connections in both cities. Measure Wi-Fi to cellular handoff and Cloudflare TURN separately.
