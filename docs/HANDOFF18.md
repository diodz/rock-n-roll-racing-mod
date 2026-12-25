# Family race recovery on phones

If a connection falters, keep the game open on each phone. When a second route is available the game can switch while you drive. A longer outage holds the last frame and shows **Play resumes automatically**. Return to the same tab after switching apps. Once all screens are visible and agree on the saved state, driving resumes. A short stretch of driving may repeat.

Tap **Pause** to wait for the creator to choose **Resume**. A refreshed tab, a different lineup, an unavailable checkpoint or repeated synchronization failures also require the creator’s attention. The room reserves a disconnected device's seats for 90 seconds after the coordinator detects the disconnect. If a seat expires, the creator can assign it locally or send another invitation. If the creator's reservation expires, open the career on that device and invite the other players again.

## How it works

- [FamilyNet](../web/family/net.js) reacts to offline and online events, interface type changes when available, failed ICE or data channels and silent input traffic. A change in reported throughput or round-trip time only checks signaling. Browsers without interface information can recover through the other checks. Signaling checks time out after four seconds, even if the old socket never acknowledges closure. Retries sleep while the browser reports it is offline.
- In automatic mode, browsers supporting live route changes keep both paths when both passed the setup test. Once a second, one end probes both. Four consecutive replies with an advantage above both 30 ms and 20% of the backup time can trigger a switch. So can two missed replies in four with a healthy backup. One end announces a switch on the new channel with a sequence number. Each resends up to eight recent state checks so the race can keep advancing.
- Each link is checked every 500 ms while driving. After two checks without input, the receiver requests extra copies. After three quiet input checks or six quiet control checks it tries the backup. If traffic stays silent on both channels for four checks, or on one channel for twelve, the pair rebuilds its connection. A brief ICE disconnection gets 3.5 seconds to clear. A change of address during sign-in allows one fresh challenge for an existing participant.
- The backup carries every sixth input history on its reliable channel, about ten small packets per second per direction at 60 Hz. Each history covers nine ticks. When a peer requests repair, the sender also copies every third input history to that peer’s active reliable channel for up to 120 sends. Both skip copies if at least 8 KiB is queued. Backup histories cannot update timing estimates, acknowledge progress or hide a stalled primary route.
- The [coordinator](../server/family/coordinator.mjs) rotates only the affected link generations. The first matching repair request wins. Reattaching the same device invalidates old offers while retaining its seat mask and the room epoch. With automatic routing, both peers [measure available paths](../web/family/routes.js) again and keep a working backup where supported.
- [Session](../web/family/session.js) stops the workers, asks the creator for one confirmed checkpoint and waits for fresh readiness and timing samples. Automatic recovery requires every browser to report the same interrupted session. That identity survives another outage during the restart. A hidden tab withholds readiness until visible. A stalled transfer gets one automatic retry. The creator sends the confirmed input history over the reliable peer channels. Play starts with a new session ID after all workers agree on the restored state hash. The coordinator never receives the journal.

## Testing routes

For normal play, open the usual site. For a controlled comparison, open the host page with `?direct=1` or `?relay=1` before creating the room. The invitation carries the same choice. Direct-only mode excludes TURN and can fail on restrictive networks. Relay-only mode takes priority if the devices choose conflicting tests. Remove the query when returning to automatic selection. The **Race network** panel shows the selected route and recovery counts.

## Repeatable checks

Use the local game, verified engine builds and [loopback browser dependencies](FAMILY-HOSTING.md). The relay fixture runs on the same machine with temporary credentials.

```powershell
node --test server/family-handoff.test.mjs server/family-session.test.mjs server/family-routes.test.mjs server/family-security.test.mjs
node server/family/check-mesh.mjs --compare --relay
node server/check-family.mjs --direct --relay
node server/check-family.mjs --race --compare --relay --handoff
node server/check-family.mjs --race --compare --relay --handoff --phones --lag
node server/check-family-four.mjs --handoff
```

The [browser test](../server/family/test-handoff.mjs) uses two Chrome profiles and real WebRTC channels. `--phones` gives each a mobile touch viewport. `--lag` adds approximately 175 ms of simulated round-trip delay with jitter and occasional datagram loss. Four tests change the route mid-race and check for uninterrupted play on the same timeline. Six others check automatic restoration after an interface change, going offline, both phones returning at different times, losing the final route, a silent signaling socket and briefly switching apps. Each restoration requires one creator checkpoint, matching worker hashes and 60 additional verified ticks. Separate checks cover manual override, page reloads and reopening the career locally.

## Phase 7 phone simulation

With two 393 × 852 touch viewports and `--lag`, the four route switches left both simulations running on the original timeline. All six interruptions resumed without a tap, including when both browsers were hidden and the creator returned a second earlier. The creator reported 15.8 seconds of total paused time across the six interruptions. Neither browser recorded additional audio gaps during those ten events. All restored hashes matched. Choosing **Pause** during a separate interruption kept both players in the lobby until the creator chose **Resume**.

This run used Chrome on one laptop, a local TURN fixture and the single-division engine from `cf53e8d`. It does not measure real mobile handoffs or the public relay.

## Earlier measurements before live route switching

Two loopback runs measured elapsed seconds from fault injection through the first 60 additional verified ticks. They include fault detection and roughly one second of resumed gameplay. The second run used `--lag` to add roughly 175 ms of round-trip delay plus jitter and occasional dropped input datagrams.

| Simulated event | New path | Loopback (s) | Added lag (s) |
| --- | --- | ---: | ---: |
| Guest changes interface, first login proof rejected | Relay | 4.25 | 6.74 |
| Creator goes offline and returns | Direct | 4.24 | 5.94 |
| Guest input channel stops delivering | Relay | 6.61 | 8.27 |
| Creator reports ICE failure | Direct | 5.03 | 7.13 |
| Guest signaling socket ignores ping and close | Relay | 8.63 | 10.33 |
| Creator control channel stops delivering | Direct | 10.58 | 13.09 |

Both runs passed all six recoveries with zero simulation mismatches. The host recorded 21.2 and 27.3 seconds of total pause time respectively. With added lag, the silent input test originally took 12.68 seconds and caused 21 and 19 audio gaps. After shortening detection and adding reliable history copies, the same test took 8.27 seconds and caused one audio gap on each screen. The other five faults had no measured audio gaps in that run. These are individual observations. Presentation can still stutter during recovery.

The [four-player test](../server/check-family-four.mjs) uses six direct links. It first changes P4's network interface, then drops only the link between P2 and P3 while both stay connected to the creator. Each time the test checks all twelve endpoints, verifies only the affected transports were replaced and compares all four workers' restored session, tick and hash. Both interruptions recovered and advanced 60 verified ticks in about 4.25 seconds each on loopback. All four reports showed two recoveries and zero mismatches. The test also replaced P4 with a fresh browser and resumed the race.

The optional `--endurance=3600` run reports `peakSkew` in sampled confirmed ticks. Each page publishes its own most recent confirmation independently. The maximum spread between those samples can include update timing differences. Worker hashes are checked separately.

These tests ran on loopback. A separate [Moto test in Jelly](MOBILE19.md#moto-g-2025-in-jelly-over-wi-fi) interrupted a real Wi-Fi connection during direct play. Both devices resumed automatically in about 6.9 seconds. The USB lobby stayed connected during this test.

To check a Wi-Fi to cellular handoff, use a phone with active mobile data and a remote player. Keep both tabs foregrounded, disable Wi-Fi during a race, then restore Wi-Fi. Check both players resume on the same part of the track, both retain control and the creator can still reopen the career. Save each device's network report for comparison. Measure actual routes between cities separately.
