# Stream a race from the host laptop

For the new version with one local simulation per device, follow [Family play with rollback](FAMILY-PLAY.md). This page covers **Play online.cmd** and the original laptop video stream.

The host laptop runs the SNES game and manages setup, invitations, pause and saves. The host's [private browser build](../README.md#build-the-browser-version) embeds the verified game library. Guests need only their invitations. In a two- to four-player game, **any driver can join online, including P1**. Up to four guests can play at once. Solo play stays local.

Each guest gets game audio and a full race view centered on their own car. The laptop splits its screen only among local drivers. With no local drivers, it shows P1's full race view for spectators. Everyone shares the hero, car and podium screens. The browser needs no microphone, camera or desktop capture.

## Play from separate devices

1. On the host laptop, open **Play in browser.cmd**. [The local game](http://127.0.0.1:8080/) opens at the title screen. Press **G**, then choose **New Game**. Count the host only if they will drive. Select **2 Player**, **3 Player** or **4 Player** and confirm with **D** or Xbox **A**.
2. In **Player setup**, every seat starts as **Local**. Keep this setting for anyone sharing the laptop. Switch each person playing on another computer or phone to **Online**. This starts or reuses a [temporary Cloudflare tunnel](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/) to the guest page. Allow a little time for the first link to appear.
3. Use **Copy link** beside each online player. Send that person the complete link privately. Each link admits one guest to a specific seat. Unused links expire after 15 minutes or when the tunnel closes, whichever comes first.
4. Guests open their links in visible browser tabs. They join automatically and can tap or click the game for sound. Keep the host tab visible and the laptop awake. Once everyone is connected, select **Continue** on the laptop. To change the count before continuing, choose **Back** and confirm cancellation of the links.
5. **P1 chooses the difficulty.** If P1 is online, the guest with the P1 link makes this choice using their own controller, keyboard or touch controls. Then everyone picks heroes in player order, buys cars and selects **Start Race** in the garage. Online players use the arrows and **D** or Xbox **A** to confirm. Auto gas starts on. Hold **D** or Xbox **A** to coast. Click the left stick or use **Controls** to switch to manual gas. See [local keyboard controls](GAMEPLAY.md#add-a-third-or-fourth-driver-in-the-browser) for people sharing the laptop.

The host can use the laptop's mouse, arrow keys or a local gamepad in **Player setup**. Press **D** or Xbox **A** to select the highlighted option. Highlighting **Online** alone leaves the seat local. Press **G** or **Start** to continue when everyone is ready. During initial setup, **F** or Xbox **B** goes back to the player count.

**Play online.cmd** is optional. It starts the tunnel in advance. A tunnel lasts up to two hours from startup, including time spent in menus or racing. Reusing the same tunnel keeps its original deadline. For a shared-screen game, use **Play in browser.cmd** and keep every player on **Local**.

### Changing seats and reconnecting

After initial setup, open **Players** below the game. Select **Done** when all online seats show **Connected**. A seat set to **Online** stays reserved for its guest until you switch it to **Local**.

| What happened | What to do |
| --- | --- |
| The host cannot find the private game engine | [Build the browser version](../README.md#build-the-browser-version) on the laptop, then reopen the game. Build with the verified USA import or reuse the verified `.local/build/game.rnrlib`. Playing and restarting use the embedded copy. |
| The title screen is silent | Click the game or press a key on the host laptop to enable browser sound. Guests can tap the picture on their own devices. |
| A guest disconnected or a link expired | A disconnect pauses play and prompts the host. Choose **Retry** for that seat, then **Copy link** and send the new link. The original link cannot be reused. |
| A local player wants to take over | Open **Players** below the game and switch that seat to **Local**. Press a button on the controller, then open **Assign controllers** to choose its seat. |
| Online play cannot start | Open the host game on port 8080, check the host's internet connection and [cloudflared installation](#what-goes-online), then choose **Retry**. You can also run **Play online.cmd** to start the helper and see any startup errors. |
| A guest needs to leave | The guest can choose **Disconnect**. The host can invite a replacement or switch that seat to **Local**. |
| **Continue** is unavailable | Check each online seat. Wait for the guest to join, retry a failed invitation or change the seat to **Local** if someone on the host laptop will drive. |
| The laptop's keys won't select a difficulty | If P1 is online, ask the person with the P1 link to choose the difficulty. The host can still pause the game and manage seats on the laptop. |
| A link will not open | Use the complete link from **Copy link**. Addresses beginning with `127.0.0.1` or `localhost` only reach the current computer. If the guest service expired, use **Retry** to request a fresh invitation. |
| The browser blocked copying | The game selects the link for you. Press **Ctrl+C** in the selected field, then paste it into a private message. |
| Time to finish | Save everyone's progress with **Garage → Save game**. **Garage → Restart** ends invitations and restarts the game. **Stop online.cmd** shuts down the guest page and all its streams early. |

### Android phone and Xbox controller

1. Pair the controller with the phone in Android's Bluetooth settings. On the laptop, keep the game visible and copy the invitation for the correct player. Open the new link in Chrome on the phone. No ROM is needed on the phone.
2. The game connects as soon as the link opens in a visible tab. Tap the picture for sound. Tap the gamepad icon to open **Controls**, press the bottom **A** button and move the left stick. The panel should show the controller name and **A / Gas** or a direction. Testing here sends no commands to the race.
3. Close the panel. When your player number appears, use the arrows and **A** to confirm. Hold **A** to coast with auto gas on or to accelerate with it off. Use the left stick or D-pad to steer.
4. On a phone the controls sit over the game until Chrome detects your controller. They return if the controller disconnects, even in full screen. Hold **A / Gas** with one thumb and steer with the other. For the largest picture, turn the phone sideways and tap the full screen icon.
5. Tap **Touch** in the toolbar to show or hide the overlay yourself. That choice lasts until the next controller connection or disconnection. Exit full screen to see the toolbar.

If the panel says **No controller detected**, tap the game, try a button and check it is paired to the phone. If the panel shows **Basic layout**, Chrome exposed a controller without a standard button map. Common Xbox controls are supported, though the physical button order can vary. If **Gamepad unavailable** appears or the buttons do not match, use touch. When **Paused by host** appears, resume on the laptop. The pause indicator requires the updated host page. An already open older host game can still use guest controls without the indicator.

### iPhone

Open your private link in Safari. Keep the tab visible so it can connect automatically. Tap the game for sound and turn the phone sideways. Use touch controls, or pair a [supported Bluetooth Xbox controller](https://support.apple.com/en-ie/111101) in **Settings → Bluetooth**. Tap the gamepad icon, press **A** and check that the panel shows the button. If Safari does not detect the controller, tap **Touch**. Tap the game to resume sound after an interruption.

Desktop WebKit with the iPhone 13 preset passed the invitation, picture, touch and reconnect checks. That build lacks native gamepads and Web Audio. Sound and physical controllers on an iPhone need device testing. Full screen is available only when the browser supports it.

### What goes online

The public endpoint serves a fixed list of guest interface files and a WebSocket at `/play`. Guests receive the game picture and sound and send their controller input. The host app, private WebAssembly engine, embedded cartridge, snapshots, asset library, packs and saves stay on the laptop. The [local engine, title and pack requests](DEVELOPMENT.md#browser-startup) are unavailable to guests. To race with edits, the host starts **Play with mods.cmd** and sets up seats as usual. The [asset explorer](ASSETS.md) runs separately on loopback and needs no public link.

The host browser generates a fresh random secret and places it in the link fragment. The guest removes that fragment from the address bar and exchanges a derived verifier to claim the one-use seat. The two browsers protect game frames, audio and input using AES-GCM with separate counters per direction. Cloudflare delivers the guest page and handles the outer HTTPS connection. Keep the invitation out of public messages and screenshots.

The host app listens on loopback port 8080. Choosing **Online** sends a local `POST /online/start` to start or reuse the helper. It accepts host connections on loopback port 8091 and passes a separate guest-only listener to cloudflared. Host checks and shutdown remain local. The relay sends JPEG pictures at up to about 30 fps and 24 kHz mono sound. Internet latency, congestion and local upload speed affect play. The host releases stale controls after about 350 ms. This mode requires no STUN or TURN configuration.

The host chooses [Remastered and widescreen racing](GRAPHICS.md) in **Garage → Graphics**. Each guest can adjust the local display filter in **Controls → Graphics**. Picture size adapts per connection. A slower stream retains the same field of view, and an older client gets a letterboxed wide picture. The relay can lower picture quality or skip a frame while continuing to process audio and controls.

On a new host machine, follow the [browser build steps](../README.md#build-the-browser-version), then install the [cloudflared executable](https://github.com/cloudflare/cloudflared/releases/tag/2026.12.0) at `%LOCALAPPDATA%\RockNRollRacingMod\tools\cloudflared.exe`, or set `RNR_CLOUDFLARED` to its absolute path. The host used the Windows AMD64 release. The optional `python scripts/web.py online` shortcut starts the helper in advance and writes startup diagnostics to `.local/online.log`. Use `node server/online.mjs --stop` to shut it down.

## WebRTC test fixtures

The old two-browser WebRTC client, Node signaling route and Cloudflare Worker remain for the automated checks below. Normal games use shared-screen controls for **Local** and the guest stream for **Online**. The test client's `#join=` links and the game's `#play=` invitations use different protocols.

Local Worker tests require no Cloudflare login or deployment. **Never stage or publish the private WebAssembly engine, ROM, snapshots or saves.** Keep them out of `server/cloudflare/.public` and any static site directory.

## Repeatable checks

```powershell
npm test --prefix server
node server/check-setup.mjs
node server/check-stream.mjs
node server/check-mobile.mjs
node server/check-mobile.mjs --iphone
node server/check-multiplayer.mjs
node server/check-webrtc.mjs
node server/cloudflare/check.mjs
node server/check-webrtc.mjs --worker
```

The setup check uses the private build in a local Chromium session. It exercises title startup, controls and player selection with a simulated online failure. The multiplayer test uses colored pictures to check concurrent invitations, seat assignment, the grid message, pause, simultaneous controls and replacing one guest. It uses local listeners by default.

With the temporary guest service already running and idle, `node server/check-multiplayer.mjs --online` uses the live guest URL. Use `node server/check-online.mjs` for the two-player live test. Each test creates and consumes its own invitations.

The mobile test uses isolated local listeners and a mobile Chromium viewport. It checks automatic connection in a visible tab, rejection of spent links, simulated controllers, touch input, the host pause indicator, and picture and button sizes in both orientations and full screen. The `--iphone` variant uses WebKit. Neither test pairs a real Bluetooth device.

The first test needs only the server dependencies. The other checks use optional development tools discoverable by Node, including through `NODE_PATH`. The browser test uses Playwright 1.59.1 and its Chromium build. The Worker checks use Miniflare 5.20261208.1 and its matching local workerd executable. Windows on ARM needs the x64 Windows workerd binary.

The WebRTC check opens two isolated headless browser contexts and uses a synthetic canvas and audio tone. It checks the video pixel color, nonzero audio samples, controller delivery, release on inactivity, and disconnect. The Worker check exercises the local Durable Object with a partial token, paired players, an attempted third join, and offer, answer and ICE messages. These checks use no game data and do not measure internet latency or controller hardware.
