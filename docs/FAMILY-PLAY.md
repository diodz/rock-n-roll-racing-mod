# Family play with rollback

Each screen runs its own copy of the game. Steering takes effect locally after a short delay. When a remote input arrives late, the game corrects the last few frames. Shared choices such as buying a car wait for everyone's inputs. Every driver gets the same track width. Only screens with multiple local drivers split during races.

## Play a first race

1. **On this laptop** double-click [Play family.cmd](../Play%20family.cmd). Keep the terminal open. First launch opens a private setup link. Later you can use [the local address](http://127.0.0.1:8096/) in that browser. Local invitations work in different browser profiles on this laptop. Keep both windows visible. For separate computers and phones, everyone needs the same [hosted family site](FAMILY-HOSTING.md).
2. **On each device** open your invitation in your usual browser. Use **Select game file** once to choose your own compatible USA SNES copy. The browser checks the file and remembers it in local storage. On this laptop the existing local file is under `.local\rom`. No game file is uploaded. Let the first race-speed test finish with the tab visible. A failing device can retry or switch to a faster one.
3. **As creator** press **G** or **Start**, choose **New Game** and select two, three or four players. Confirm with **D** or Xbox **A**. Give the career a name. A one-player game stays local.
4. Choose **Local** for each driver on this screen. For a remote player choose **Online** and send the single-use link privately. For two or more drivers sharing a remote screen, open those seats and use **Share one screen**. This replaces the individual links for those seats. Invitations expire after 15 minutes.
5. Guests check their seats and rules, then press **Join race**. When every browser is ready, the creator chooses **Continue**. Take turns choosing drivers and cars. Each browser's first local controller operates its first assigned seat, even if it is P3 or P4.

To allow a sibling to start future careers, the administrator opens **Devices → Create approval link**. Send it privately and have the sibling open it once in the browser they intend to use. They can then start their own game and invite others without the administrator present. The creator of an active room must stay connected. An invitation for one race grants no ongoing hosting privileges.

## Controls and display

| Seat on this screen | Steer | Confirm or accelerate | Back | Start |
| --- | --- | --- | --- | --- |
| First | Arrows | D | F | G |
| Second | I J K L | Z | X | Enter |
| Third | 8 4 5 6 | 1 | 2 | Minus |
| Fourth | Numpad 8 4 5 6 | Numpad 1 | Numpad 2 | Numpad Enter |

On a phone, rotate to landscape and tap **Fullscreen**. Touch controls overlay the picture in landscape. In portrait they move below the single-player view. Press a button on a paired controller to let the browser detect it. The overlay hides automatically and **Touch** toggles it manually. Keep each tab visible. Switching away pauses the game.

**Settings** lets each browser choose its own picture and device name. Automatic performance reduces filtering and can temporarily show the original pixels when drawing falls behind. The status bar shows simulation speed in Hz and drawing speed in fps.

## Rules and careers

Use **Rules** before starting, or choose **Family site address** in the gameplay editor and then **Play online**. The default destination is the local test. Enter only the root address of your own hosted site when using it. The editor sends the current valid draft through the browser URL fragment. The invitation includes validated rules, including any speed, circuit and lap changes. Each guest can review the summary and all 152 editor values before joining.

**Pause** or **Esc** stops everyone at the most recent agreed point. A disconnected seat is reserved for 90 seconds. Rejoin in the original browser or have the creator assign the missing seat locally or invite a replacement. Choose **Resume** to continue. Ending the room closes every connection.

Only the creator's browser automatically saves this career. The game saves at verified milestones, roughly every 30 seconds during a race and on pause. **Careers → Continue** keeps the same drivers, vehicles and progression, while allowing different seat assignments. Three revisions are retained. Existing laptop saves and the [streamed version](NETPLAY.md) remain separate.

Use **Export latest** with a private passphrase and keep the resulting `.rnrcareer` file secure. **Import backup** creates a separate career on an approved browser. A backup contains the input history and rules. It omits the game file, device approval and machine memory. Losing browser storage, switching addresses or using private browsing can leave you without access to saved data. Export before changing browsers or domains. A compatible engine build is required.

## Compare connections

During a race choose **Network → Download report** before pausing. The report resets on resume. Drive and steer on every screen for at least a minute. Check that all driving devices have measurements. Compare the slowest driving p95, correction depth, waits and audio gaps. A driving p95 of 80 ms means 95% of sampled presses reached a drawn frame in at most 80 ms. The estimate excludes physical controller polling, Bluetooth and display scanout.

Use both California and Chile connections for the first comparison. Try direct play and [a forced TURN relay](FAMILY-HOSTING.md#real-network-verification-and-recovery) in separate sessions. The browser negotiates paths using ICE. The game samples all peer links before starting and adapts the input queue during play. Dedicated regional servers and automatic comparisons between multiple relay cities require separate work and measured evidence.

## Verification and limits

The [runtime guide](FAMILY-RUNTIME.md) covers the engine and rollback checks. The [hosting guide](FAMILY-HOSTING.md) covers setup, privacy and service tests. These additional integration checks use disposable browser profiles and the local USA game file. The worker runs use the local Cloudflare emulator with disposable storage.

```powershell
npm test --prefix server
node server/cloudflare/family-stage.mjs
node server/cloudflare/family-preflight.mjs
node server/check-family.mjs --race --lag --cold
node server/check-family-four.mjs --race --worker
node scripts/family-simulation-test.mjs --two
node scripts/family-simulation-test.mjs --three
node scripts/family-simulation-test.mjs
```

- The two-profile test adds approximately 175 ms round-trip delay, jitter and 1% unreliable packet loss at the browser send boundary. The browser's own RTT counter still measures loopback. The test covers both page reloads, reconnecting, the touch overlay, simulated gamepad detection and continuing with two seats on one screen.
- The four-profile test uses original graphics and a cached device benchmark. It checks six peer connections in both directions before and during a race, replaces P4 with a new browser, and verifies synchronization after resuming.
- Recovery replays a verified input history on a new device. Long careers may take minutes to restore. The initial history limit is 2,000,000 simulation ticks per career, about nine hours and fourteen minutes. The creator's encrypted local checkpoint cache can accelerate recovery.
- Desktop WebKit, Chrome's phone-sized viewport and simulated network delays cannot establish actual phone performance or California–Chile latency. Before relying on it for a full career, check physical phones, controller reconnection, cellular networks, real relay access, a sustained hour of play and restoring a backup after changing devices.
