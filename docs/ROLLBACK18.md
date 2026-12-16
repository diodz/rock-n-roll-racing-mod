# Phase 18B · Adaptive input delay

## What changes in a race

The [native timeline](../game/runtime/rnr_timeline.c) schedules each device's local inputs one to three ticks ahead. The previous controller could lower that delay to one tick on a steady long route because it counted only stalls and corrections of at least six ticks. Frequent smaller corrections could then keep one driver replaying substantially more frames than the others.

The new controller measures the worst recent incoming tick age and the worst age reported by peers. A fast pair can now take account of the third player's distant connection. Each device contributes at most once per racing clock. Age samples require 16 sequenced reports and expire after eight clocks without fresh progress. A duplicate, out-of-order datagram or reliable repair cannot refresh the sample.

* Every 60 racing clocks, consider the last second of input ages, unconfirmed depth and replay counts. If at least 16 clocks reached three ticks, target a two-tick delay. At five ticks, target three. Four or more stalls or corrections of at least six ticks also target three. Deliberate pacing waits are excluded from the stall count.
* Increase by at most one tick per interval. Reduce by one only after six consecutive calmer intervals with fewer than four clocks at the relevant threshold. A stall or six-tick correction interrupts a reduction from three. Leaving a race clears the evidence. Menus still require confirmed input.
* Keep the negotiated prediction limit, packet format, hash agreement, input journal and save state unchanged. Changing the delay affects when future button presses enter the journal. Growing the queue repeats held state without duplicating taps. Shrinking the queue preserves a short press for the next writable row.

One extra scheduled tick adds about 16.6 ms at 60 Hz. In the asymmetric test each driver eventually queued three ticks instead of one, an extra 33 ms of local lead in exchange for less corrective work. Nearby devices still settled at one tick. Actual button-to-screen latency also depends on the controller, browser scheduling, display and any stalls.

## Repeatable measurements

[rollback-adaptation.mjs](../scripts/rollback-adaptation.mjs) ran 1,920 racing clocks per trace with one WebAssembly instance per player. Each release received the same pad samples and directed link conditions. Simulated delivery times, duplicates and loss depend on the clock and endpoints, so extra repair messages cannot shift subsequent loss. All devices agreed through tick 1,860 in every run and restored the digest computed from the confirmed inputs. The counts below are replayed **ticks** on the busiest device and across the whole room, from `bd741b6f` to `b524be0b`. They measure corrective simulation work, not elapsed time.

| Simulated route, one-way delays in ticks | Busiest device | Room total | Final delay by device |
| --- | ---: | ---: | --- |
| 2 players, 1 each way | 0 → 0 | 0 → 0 | 1/1 → 1/1 |
| 2 players, 3 each way | 729 → 402 | 1,457 → 804 | 1/1 → 2/2 |
| 2 players, 2 outbound and 8 return, ±1, 1% loss | 1,483 → 813 | 2,715 → 1,524 | 1/1 → 3/3 |
| 3 players, one 6 ticks away, nearby pair 1, ±2, 2% loss | 2,008 → 1,432 | 5,129 → 3,796 | 3/3/1 → 3/3/3 |
| 4 players, 7 each way, ±3, 4% loss, initial delay 2 | 3,098 → 3,070 | 11,969 → 11,862 | All 3 → all 3 |
| Same 4-player route, high RTT detected at setup, initial delay 3 | 3,041 → 3,041 | 11,751 → 11,751 | All 3 → all 3 |
| 4 players, 1 then 8 then 1 each way | 1,452 → 1,420 | 5,781 → 5,653 | All 1 → all 1 |

Stalls plus paced waits were unchanged in all seven traces. The asymmetric case had three waits on one device. The three-player case had one on each of two devices. All other traces had zero. The recovery case rose from one tick to three by clock 540, then returned to one by clock 1,680. When setup already selects the maximum lead, the controller cannot add more. These are local simulations, with no measurement of an actual international link or physical phone.

## Verification

Preserve the prior verified `rnr.js` and `rnr.wasm` together in a private directory before rebuilding. Substitute that path for `.cache/18b/baseline` below. Both scripts also accept `--candidate DIR` to exercise an isolated build. The trace, packet and parity tests require no game data. The full races use the existing verified local import.

```sh
python scripts/web.py family
node scripts/rollback-adaptation.mjs --reference .cache/18b/baseline
node scripts/phase2-parity.mjs
node --test server/family-timeline.test.mjs
node scripts/family-simulation-test.mjs --mesh --full-race --verify-audio --objects --two --opponents
node scripts/family-simulation-test.mjs --mesh --full-race --verify-audio --objects --three --auto-gas
node scripts/family-simulation-test.mjs --mesh --full-race --verify-audio --objects
node scripts/family-simulation-test.mjs --reference .cache/18b/baseline --full-race --objects
```

The [C timeline tests](../game/tests/native/test_rnr_timeline.c) passed with warnings treated as errors. They cover simultaneous remote seats, stale feedback, short presses during both delay transitions, menu isolation and disabled adaptation. The packet suite passed all 18 cases. The Phase 2 comparison matched the frozen JavaScript reference for 12,788 steps and 33,542 packet deliveries with fixed input delay. The adaptive traces above exercise the new policy separately.

The [full-race simulation](../scripts/family-simulation-test.mjs) now supports one worker per driver with `--mesh`. It introduces late, dropped and duplicated packets, pauses the race, rebuilds every peer from the agreed journal and rotates the seats. It checks every peer's podium, controller history, agreed hash and prizes, and compares replay audio against a separate unfiltered engine for the first device.

| Independent devices | Agreed tick | Replayed audio frames checked | Mismatches |
| ---: | ---: | ---: | ---: |
| 2 | 4,680 | 554 | 0 |
| 3 | 5,580 | 1,238 | 0 |
| 4 | 6,300 | 2,004 | 0 |

The original two-worker cases also passed with two, three and four seats at ticks 4,740, 5,520 and 6,120 respectively. Those cases used the same commands without `--mesh`, omitting `--objects` for two seats. The release comparison fixes the same delay on both builds so they consume identical inputs. It matched state bytes through a complete four-seat race, including 440 restores, 1,763 replayed audio frames, cold replay of the agreed checkpoint at tick 6,120 and prize settlement. A delayed press can dismiss the podium before that checkpoint. The test verifies the checkpoint hash and then checks awards from the first podium frame to avoid counting paid prizes twice. This comparison covers game-state compatibility. Encrypted backup import and browser storage are separate tests.
