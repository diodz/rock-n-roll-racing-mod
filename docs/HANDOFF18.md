# Phase 18C · Recovering a race after a network change

Keep the game open and visible on every device. If the phone loses Wi-Fi during play, the game holds the race while the phone reconnects. The room reserves a disconnected device's seats for 90 seconds after the coordinator detects the disconnect. Once everyone is back, the game restores the creator's last agreed frame. A short stretch of driving after that frame may repeat.

An intentional pause, hidden page, refreshed tab or unavailable checkpoint requires the creator to choose **Resume**. If a seat expires, the creator can assign it locally or send another invitation. If the creator's reservation expires, open the career on that device and invite the other players again.

## How it works

- [FamilyNet](../web/family/net.js) reacts to offline and online events, interface type changes when available, failed ICE or data channels and silent input traffic. A change in reported throughput or round-trip time only checks signaling. Browsers without interface information can recover through the other checks. Signaling checks time out after four seconds, even if the old socket never acknowledges closure. Retries sleep while the browser reports it is offline.
- During play, each link is checked every 500 ms. Four consecutive checks without unordered inputs or twelve without reliable messages trigger repair. The monitor stops during pauses and setup. A brief ICE disconnection gets 3.5 seconds to clear before repair. If an existing participant changes IP addresses while signing in again, the browser can request one fresh challenge. Invitations are never retried this way.
- When the simulation accepts an input repair request, the sender also copies every third input history to that peer’s reliable channel for the next 120 sends. It skips the copies when 8 KiB or more is queued. Copies cannot reset the input monitor, conceal datagram loss or feed the input delay estimator.
- The [coordinator](../server/family/coordinator.mjs) rotates only the affected link generations. The first matching repair request wins. Reattaching the same device invalidates old offers while retaining its seat mask and the room epoch. With automatic routing, both peers [measure available paths](../web/family/routes.js) again and retire the losing transport.
- [Session](../web/family/session.js) stops the workers, asks the creator for one confirmed checkpoint and waits for fresh readiness and timing samples. Automatic recovery requires every browser to report the same interrupted session. The creator sends the confirmed input history over the reliable peer channels. Play starts with a new session ID after all workers agree on the restored state hash. The coordinator never receives the journal.

## Testing routes

For normal play, open the usual site. For a controlled comparison, open the host page with `?direct=1` or `?relay=1` before creating the room. The invitation carries the same choice. Direct-only mode excludes TURN and can fail on restrictive networks. Relay-only mode takes priority if the devices choose conflicting tests. Remove the query when returning to automatic selection. The **Race network** panel shows the selected route and recovery counts.

## Repeatable checks

Use the local game, verified engine builds and [loopback browser dependencies](FAMILY-HOSTING.md). The relay fixture runs on the same machine with temporary credentials.

```powershell
node --test server/family-handoff.test.mjs server/family-session.test.mjs server/family-routes.test.mjs server/family-security.test.mjs
node server/family/check-mesh.mjs --compare --relay
node server/check-family.mjs --direct --relay
node server/check-family.mjs --race --compare --relay --handoff
node server/check-family.mjs --race --compare --relay --handoff --lag
node server/check-family-four.mjs --handoff
```

The [browser test](../server/family/test-handoff.mjs) uses two Chrome profiles, including a touch viewport, and real WebRTC channels. It changes the relative delay of route probes to alternate the winning path. For every interruption it checks the creator published exactly one checkpoint, both workers restored its tick and hash, only the desired transport remained, and both devices verified at least 60 more ticks without pressing Resume. It also checks that a bandwidth notification alone leaves a healthy socket in place. The surrounding test covers manual pause, reloading each page and opening the career locally.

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
