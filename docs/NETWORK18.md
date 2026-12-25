# Phase 18 · Family network tests

For ordinary play, use the regular site address. Each pair of browsers tests both paths when a relay is available. A four-player room can use a different path on each of six connections. Two usable routes allow a switch during a race. The [input queue](ROLLBACK18.md) adapts while driving and [connection recovery](HANDOFF18.md) repeats the route test on reconnected pairs.

## Measure Berkeley to Santiago

Use the same two driving devices, seats, circuit, settings and networks in both runs. Keep the game visible, one local driver per phone. Use two people in the actual locations. A VPN or a delay setting cannot establish which path is better there.

1. On the creator's usual address, append `?direct=1` before opening the site. Create a new two-player room and invite the other driver. The private invitation carries the same setting. In **Network**, check that the other seat says **direct**. If the link fails, record that failure and try the relay separately.
2. Race for at least a minute. Each person should press, release and change steering direction at least 20 times during driving. Aim for two minutes with no pauses. Open **Network** and wait until both drivers appear in the **Since joining** count. Choose **Download report** on both devices before leaving. Keep the files separate by run.
3. Use a fresh room and a new invitation with `?relay=1` on the creator's address. Confirm **relay**. Repeat on the same track with the same settings. Keep the Battery saver choice unchanged throughout each run.
4. On each device, open **Performance → Compare direct and relay** and select that device's two JSON files. You can also use **Network** in the lobby. Each comparison runs locally. It checks the seats, duration, route readings, press counts, pauses, recovery, mismatches and Battery saver. Each driver needs a minute of driving, a fresh reading at download time and the same Battery saver setting in both runs. If a reading is stale, download again with both players still connected and driving. Files cannot establish the players' location or that the same people drove both times.
5. Compare the higher of the two drivers' 95th-percentile input times. Smaller values mean the slowest player saw their inputs sooner. Inspect gaps and waits on **each** device. Reverse the run order and repeat to check variation. Return to the regular address for automatic selection. Record a failed route separately from a slow one.

To compare from the project root, use the same two files on one computer.

```powershell
node scripts/compare-network.mjs direct.json relay.json
```

## Read a report

| Reading | Interpretation |
| --- | --- |
| Driving p95 | Browser input sample to first drawn picture at or after the assigned tick. Excludes controller polling, Bluetooth, display scanout and releases. |
| Live values | Most recent 120 presses per category. The other screen's live data expires after five seconds without an update. |
| Since joining | All sampled driving presses on each participating screen since joining on this page. Rounds up to 1 ms through one second, then 100 ms. Spectators are excluded. |
| Setup median, RTT | The setup trial and current network round trip. Neither measures input response directly. |
| Prediction, rewinds, replayed | Ticks ahead of confirmation, corrections made and work repeated. One correction can replay several ticks. |
| Waits, paced | Blocked advances and deliberate pacing to stay near other drivers. |
| Gaps | More than 50 ms between drawn race pictures, or an audio buffer running out during playback. Muted audio cannot establish playback quality. |
| Recovery | Interruptions, resumes and elapsed time from network interruption to resumed simulation. A manual pause is separate. |
| Slow time | Approximate time driving below 55 simulation ticks/s. Graphics can run at 30 fps with full-speed simulation. |

**Download report** saves version 2 JSON. The last 32 local events under `session.events` identify route changes, interruptions and automatic restarts with elapsed times. The `droppedEvents` count tracks earlier events that rolled off the list. The report keeps session totals across pauses and a rolling history of 240 windows of roughly 30 seconds. Pauses close a window early. Time estimates use the driving state at each worker update and omit suspended time. Route counts are observations on this device's own links. Input times from a screen that reloads begin again. Download before leaving a room or reloading the page.

Peers receive numeric diagnostics during play. Downloads contain seat labels, measurements and optional completed battery readings. They omit device identifiers, driver names, address candidates, game files, save contents and invitation tokens. The comparison uses the selected files in memory and displays numerical results only.

## Local checks

Use the [private Family build and browser dependencies](FAMILY-HOSTING.md). These commands create temporary rooms. The local relay fixture uses disposable credentials.

```powershell
node server/cloudflare/family-stage.mjs
node server/cloudflare/family-preflight.mjs
node --test server/family-report.test.mjs server/family-session.test.mjs
node server/check-family.mjs --worker --library --race --field-sample --direct
node server/check-family.mjs --worker --library --race --field-sample --relay
node scripts/compare-network.mjs "$env:TEMP/rnr-family-evidence/loopback-direct.json" "$env:TEMP/rnr-family-evidence/loopback-relay.json"
node scripts/compare-network.mjs "$env:TEMP/rnr-family-evidence/loopback-peer-direct.json" "$env:TEMP/rnr-family-evidence/loopback-peer-relay.json"
node server/check-family.mjs --worker --library --race --compare --relay --handoff --backup --migration=mobile
node server/check-family-four.mjs --handoff
node server/check-family-four.mjs --distant-pair --endurance=120
node server/check-family-four.mjs --endurance=3600
node server/check-family-four.mjs --long-history
```

With the checks for fresh readings and per-screen Battery saver in place, both screens recorded 69 seconds of driving in each room. Each device's files showed a worst driving p95 of 52 ms direct and 50 ms through the test relay. Simulation averaged 60.1 Hz on both screens. Each screen recorded one frame gap and zero audio gaps per run. An earlier local run measured 49 ms direct and 51 ms through the relay. The order changed between runs. These results cannot identify a preferred route between the two cities.

The distant-pair check delays the four links between P1/P2 and P3/P4 after the first inputs identify the seats. Each direction adds 87 ms with up to 14 ms of variation on input datagrams and drops every 97th input. Two links within the pairs stay at loopback speed. Setup still measures the local network. The test checks actual browser simulation progress and the increased input queue on every device.

In a two-minute run each browser held 60.1 Hz. Driving p95 was 80, 80, 79 and 80 ms for P1 through P4. There were five or six waits per screen, one to two frame gaps each, one audio underrun on P4 and zero mismatches. A second run with this network profile can produce different results. The earlier run measured 80–81 ms and zero audio underruns. These are synthetic delays. For three or more devices, each report can only identify paths involving that device. Check each driver's report before interpreting a whole-room result.

The full-hour check steers and advances menus on four independent browsers. Each screen owns one driver and one camera. It checks all six links, the rate of agreed inputs and replacement of P4 after sustained play. Replaying a long career on the replacement browser can take several minutes.

On the development laptop, four Chrome profiles completed 3,600 seconds on direct local links with about 3,560 seconds of simultaneous driving. Confirmed progress averaged 60.08 Hz. Each reported zero simulation mismatches and audio underruns, four waits and 47 ms driving p95 across 4,353 or 4,354 presses. The widest spread between sampled confirmations was 60 ticks, one reporting interval. This run preceded the final silent-channel recovery changes. The original test timed out after 30 seconds waiting for the replacement to replay the hour. The updated test allows time proportional to the journal length while the game retains its 30-second timeout for a complete lack of progress.

The separate `--long-history` regression creates a new 218,100-tick journal using the verified engine and ordinary controller inputs. During replay the lobby shows progress per seat. The local Worker run loaded four browsers in 37.35 seconds and replaced P4 in 34.12 seconds, measured from the creator pressing Continue or Resume to 120 additional confirmed ticks. All four confirmed tick 218,700 after replacement and passed the camera and link checks. This test used a fresh journal of equivalent length. The original endurance session was disposable.

### Full-hour repeat with replacement

With the silent-channel recovery changes and scaled replay timeout, `--endurance=3600` passed through orderly exit. Four Chrome profiles on the laptop sustained 3,600.48 seconds of play, including 3,558.77 seconds of simultaneous driving. Confirmed progress averaged 60.08 Hz. The largest separation between sampled confirmations was one reporting interval. Each browser averaged 55.5 drawn frames per second and recorded five waits. Each saw 46 ms driving p95 across 4,352 to 4,354 sampled presses. These measurements include the initial menus and race setup in the per-device totals.

| Screen | Frame gaps over 50 ms | Audio underruns | Simulation mismatches |
| --- | ---: | ---: | ---: |
| P1 | 30 | 0 | 0 |
| P2 | 24 | 0 | 0 |
| P3 | 27 | 0 | 0 |
| P4 | 23 | 0 | 0 |

After the hour, the test closed P4's browser and joined a fresh profile to the same career. From the creator resuming, replay and 120 additional confirmed ticks took 32.13 seconds. All four browsers reported tick 218,160. The test verified one widescreen view per driver, all six links in both directions, and clean session shutdown. All connections used local WebRTC. The intercity test remains separate.
