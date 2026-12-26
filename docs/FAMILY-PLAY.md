# Family play with rollback

Each screen runs its own copy of the game. Steering takes effect locally after a short delay. When a remote input arrives late, the game corrects the last few frames. Shared choices such as buying a car wait for everyone's inputs. Every driver gets the same track width. Only screens with multiple local drivers split during races.

## Play a first race

1. **On this laptop** install the [browser build tools](../README.md#browser-build-tools) and double-click [Play family.cmd](../Play%20family.cmd). Keep the terminal open. First launch opens a private setup link. Later you can use [the local address](http://127.0.0.1:8096/) in that browser. Local invitations work in different browser profiles on this laptop. Keep both windows visible. For separate computers and phones, everyone needs the same [hosted family site](FAMILY-HOSTING.md).
2. **On each device** open the invitation in your usual browser. On a family site with automatic loading, approved hosts get the game immediately. Guests review the race settings and press **Join race** to load it. The browser checks and stores the private `.rnrlib` asset library for future races. It contains graphics, sounds, tracks and gameplay tables used by the WebAssembly engine. Keep the tab visible during the first speed test. If automatic loading fails, press **Try again**. For manual setup or the default laptop server, use **Select game file** to choose your private `.rnrlib` library or a compatible USA SNES copy. On the laptop the [embedded browser build](../README.md#build-the-browser-version) creates `.local\build\game.rnrlib`. Existing browsers convert their saved copy automatically.
3. **As creator** press **G** or **Start**, choose **New Game** and select two, three or four players. Confirm with **D** or Xbox **A**. Give the career a name. A one-player game stays local.
4. Choose **Local** for each driver on this screen. For a remote player choose **Online** and send the single-use link privately. For two or more drivers sharing a remote screen, open those seats and use **Share one screen**. This replaces the individual links for those seats. Invitations expire after 15 minutes.
5. Guests check their seats and rules, then press **Join race**. When every browser is ready, the creator chooses **Continue**. Take turns choosing drivers and cars. Each browser's first local controller operates its first assigned seat, even if it is P3 or P4.

To allow a sibling to start future careers, an administrator opens **Devices → Create approval link**. Send it privately and have the sibling open it once in the browser they intend to use. They can then start their own game and invite others without the administrator present. The creator of an active room must stay connected. An invitation for one race grants no ongoing hosting privileges.

Open **Settings** to see your browser’s device code and role. Administrators can match that code in **Devices**, which also shows each connected browser’s platform when available. The code identifies the browser and cannot be used to sign in.

**Settings → Clear downloaded game assets** clears the asset library and temporary checkpoints from this browser. Your saved careers, device approval and other devices are unaffected. Automatic loading stays off on this browser until you choose **Load game** or select a game file. The browser repeats its speed test when you load the assets again.

## Race music

On the Family admin device, open **Music → Add MP3s** outside a room. Select one or more files up to 25 MB each. You can preview, rename, disable or delete songs. Disabling keeps the upload for later. Deleting removes it for everyone. The library holds up to 160 tracks.

With at least one enabled upload, the first race and unclaimed picks use a shuffled set of uploads. Each played upload counts toward that set. A manual choice can repeat any track. The host can switch to **Settings → Soundtrack → Original only** for the next race. With no enabled uploads the game plays its usual music.

After awards, the highest-placed human finisher gets a song list in the garage. Other players can keep shopping. If the winner leaves the list untouched for five seconds, it closes and shuffle continues. Browsing the list or reopening it cancels the time limit.

Choose an upload or one of the five SNES scores. Use up/down and Xbox A to pick, B to dismiss and LB to reopen. The first keyboard uses arrows, D, F and E. You can also tap a title or the **Change** button. The winner can change the choice until the next grid. With no human finishers, shuffle continues.

Everyone in the room hears the same song from the starting grid through the awards. It keeps playing without restarting at the finish, loops as needed and quiets down while Larry speaks. Pausing the race also pauses the music. The usual garage music returns when you leave the results. **Settings → Race music** sets a separate level on each device. If a track fails to load, that device falls back to game audio.

## Controls and display

**Auto gas** starts on. Hold Xbox **A**, the touch **A**, or your throttle key to coast. Release to accelerate. Click the left stick (**L3**), tap **Auto gas** on the touch overlay, or open **Settings** to turn it off. With manual gas, hold the same button to accelerate. Both modes use the same button to confirm menu choices.

Each browser remembers the choice for each local controller slot. If you join a race alone as P3, use your first controller or the first keyboard row. Your choice follows that controller slot when you change seats. Other devices set their own preferences.

On phones, automatic graphics use 2× resolution and lighter effects during races. Choose **Quality** under **Performance** to favor more detail. Menus keep their detailed portraits either way. Switching away from an online race holds the room until all players return.

| Seat on this screen | Steer | Confirm or throttle | Back | Start |
| --- | --- | --- | --- | --- |
| First | Arrows | D | F | G |
| Second | I J K L | Z | X | Enter |
| Third | 8 4 5 6 | 1 | 2 | Minus |
| Fourth | Numpad 8 4 5 6 | Numpad 1 | Numpad 2 | Numpad Enter |

On a phone, keep one local driver and assign the other seats online. Rotate to landscape and tap **Fullscreen**. Touch controls overlay the picture in landscape. In portrait they move below the single-player view. Press a button on a paired controller to let the browser detect it. The overlay hides automatically and **Touch** toggles it manually. If you switch apps, return to the same tab and leave it visible. See [phone controls](CONTROLS19.md) for reconnecting a controller, steering with two fingers and iPhone fullscreen.

**Settings** lets each browser choose its own picture and device name. With **Remastered** graphics and **Automatic** performance, slow races drop lighting first and then simplify track surfaces. Cars and the dashboard keep their remastered artwork. Driver selection and the car shop keep their screen resolution even if the browser draws at 30 fps. The status bar shows simulation speed in Hz and drawing speed in fps.

**Settings → Battery saver** halves race pictures to around 30 fps and reduces lighting. The game still processes controls and sound at the normal speed. The switch is off by default and affects only this browser. For a [battery check](MOBILE19.md), open **Performance** in solo play or **Network** after joining a room.

## Rules and careers

Choose **Rules → Race → Game mode** to play **Career**, **Points Cup** or **Win Chase**. Under **Vehicles** you can [assign equipment to any button](MOTORSPORT.md#phase-21--flexible-equipment), change armor, set upgrade limits and choose paint colors. Leave a seat on **Dealer car** in **Fleet** to follow the model rules. Family adds orange, silver, purple and white for every model.

The Family Dirt Devil fires Rogue Missiles on **X**, boosts with Lightning Nitro on **B** and launches Jump Jets on **Y**. Use **A**, **F** and **S** on the P1 keyboard. For a boosted jump, tap **Y** then **B** in the air, boost before jumping, or press **B + Y** together. You can also tap **B** after driving off a ramp.

Selecting **Family** sets [Jet-assisted shortcuts](GAMEPLAY.md#jet-assisted-shortcuts) to six checkpoints per charge. To change the limit, choose **Rules → Race → Shortcuts** and select 2–5 or Original, then **Use these rules**. The invitation shows the host’s limit to all players. Shared tuning updates preserve the host’s choice. Existing careers and personal presets keep their own rules.

To race a custom cup, open **Rules → Race → Track editor** on the creator’s device. Choose **Load cup → Frontier Cup · example** for a ready-made tour or **New cup** to draw the first track. Select **Save cup** to keep a separate editable copy, then **Use championship → Use these rules** before starting a new career. Each guest sees the schedule in the invitation. Everyone receives the same routes and settings, including custom drivers. A saved career keeps its original cup even if you later edit or delete the library copy.

The laptop game and the family site have separate libraries. To move a cup between them, use **Export cup** in one editor, then **Import cup** and **Save cup** in the other. Guests joining your career through an invitation need no separate cup file. [Track editor and championship guide](COURSES.md#visual-track-editor)

For the bonus track, choose **Rules → Race → Circuit → Switchback 37 → Use these rules** before starting a new career. Leave **Track laps** blank for three laps, or enter `37=1` for a quick one-lap race. The invitation shows the selected course. It repeats on each planet for this career. Choose **Original order** when starting a career with the regular schedule. Resuming a career restores its saved rules.

Use **Rules** before starting, or choose **Family site address** in the gameplay editor and then **Play online**. The default destination is the local test. Enter only the root address of your own hosted site when using it. The editor sends the current valid draft through the browser URL fragment. The invitation includes validated rules, including any speed, circuit and lap changes. Each guest can review the summary and all 152 editor values before joining.

A fresh browser starts on **Original** with the 15 built-in drivers. On an approved device, choose **Rules → Presets → Family → Use these rules** once to follow the shared drivers and gameplay settings. If you used Family before shared settings were introduced, select it again to opt in. Each host keeps their own course, speed, laps, fleet, race mode and computer difficulty. Choose **Original → Use these rules** to return to the default roster and rules.

To share changes, edit the roster or gameplay, open **Presets → Save Family settings** and confirm. Choose **Use these rules** to play with them on this device. Other hosts following Family pick up the changes on refresh or when creating a new game. Existing rooms and saved careers keep their rules. If two hosts edit at once, the second draft stays open. Save it as a named preset before using **Reload Family** to replace the draft.

Before starting a career, open **Rules → Drivers → Add driver** on the host. Add up to eight family members. Give each one a name and home planet, choose a portrait, set bonuses and optionally upload a short recording of their name. A **Computer role** lets an unselected driver race as a boss or rival when that seat is free. It leaves the chosen computer difficulty alone. See the [character creator guide](ASSETS.md#create-a-driver) for cropping and recording tips.

To hide a driver from **Select Hero**, open **Rules → Drivers**, choose their portrait and clear **Available for selection**. This works for built-in drivers such as Olaf and for custom drivers. It keeps their bonuses, portraits and computer roles intact. **Custom only** makes just the custom drivers selectable. **Show all** restores every choice. Keep at least one driver available per human player. Save the preset to keep these choices, or use **Presets → Save Family settings** to share them.

Choose **Use these rules** and start a **new game**. In **Select Hero**, move left from the first available driver to reach the last one. The same roster works with local seats, online seats and a mix of both. Guests see names in the invitation preview and automatically receive the converted portraits and recordings when they join. Keep exported presets private because they include that media. The source photo and original recording stay on the device where you edited them.

**Pause** or **Esc** stops everyone at the most recent agreed point. If the connection drops, leave both tabs open. A brief interruption can clear while you drive. For a longer interruption, the game shows **Reconnecting…** over the race and [resumes automatically](HANDOFF18.md) once the same players are back and all screens agree. A short stretch of driving may repeat. Tap **Pause** during recovery if you want to wait. The creator chooses **Resume** after a deliberate pause, a page reload, a lineup change or a failed recovery check. A disconnected seat is reserved for 90 seconds. After that, the creator can assign it locally or invite someone else. Ending the room closes every connection.

Only the creator's browser automatically saves this career. The game saves at verified milestones, roughly every 30 seconds during a race and on pause. **Careers → Continue** keeps the same drivers, vehicles and progression, while allowing different seat assignments. Three revisions are retained. Existing laptop saves and the [streamed version](NETPLAY.md) remain separate.

Use **Careers → Export latest** with a private passphrase of at least eight characters and keep the resulting `.rnrcareer` file secure. On the destination device, open **Careers → Import backup**, enter the same passphrase and choose the file. On a phone you can press **Go** on the keyboard to open the file picker. The import creates a separate career on an approved browser. A backup contains the input history and rules. It omits the game file, device approval and machine memory. Losing browser storage, switching addresses or using private browsing can leave you without access to saved data. Export before changing browsers or domains. A compatible engine build is required.

## Compare connections

Use the normal family address. When someone joins, each pair of screens checks the direct connection and the Cloudflare relay if available. You may see **Comparing routes…** briefly. The game considers typical round-trip time, slow replies and lost packets in both directions. Close results favor a direct connection. One screen can connect directly to one sibling and through the relay to another. Drivers sharing a screen share its connections.

Open **Network** in the lobby or during play to see the selected route for each screen. **Setup median** shows the original test times. **RTT** tracks the current connection. When both paths work, the browsers keep a backup and can switch during play if one path stalls or the other stays faster. Reconnecting tests that pair again.

Choose **Network → Download report** before leaving or reloading. The report includes the last 32 connection events on this device, including route switches and automatic recovery times. Live values reset on resume. **Since joining** keeps totals across pauses and reconnections on the same page. A driving p95 of 80 ms means 95% of sampled presses reached a drawn frame in at most 80 ms. The estimate excludes controller polling, Bluetooth and display scanout.

For a [California–Chile comparison](NETWORK18.md), use fresh rooms with `?direct=1` and `?relay=1` on the creator's address. Save both reports on the same device. Open **Compare direct and relay** in **Performance** or **Network**. Use the regular address again for automatic selection.

## Verification and limits

The [runtime guide](FAMILY-RUNTIME.md) covers the engine and rollback checks. The [hosting guide](FAMILY-HOSTING.md) covers setup, privacy and service tests. These additional integration checks use disposable browser profiles and the local USA game file. The worker runs use the local Cloudflare emulator with disposable storage.

```powershell
npm test --prefix server
node server/cloudflare/family-stage.mjs
node server/cloudflare/family-preflight.mjs
node server/check-family.mjs --race --lag --cold
node server/check-family-four.mjs --race --worker
node server/check-family-four.mjs --race --worker --mixed-graphics
node server/check-family-four.mjs --handoff
node server/check-family-four.mjs --distant-pair --endurance=120
node server/check-family-four.mjs --endurance=3600
node server/check-family-controls.mjs
node scripts/family-simulation-test.mjs --two
node scripts/family-simulation-test.mjs --three
node scripts/family-simulation-test.mjs
```

- The two-profile test adds approximately 175 ms round-trip delay, jitter and 1% unreliable packet loss at the browser send boundary. The browser's own RTT counter still measures loopback. The test covers both page reloads, reconnecting, the touch overlay, simulated gamepad detection and continuing with two seats on one screen.
- The four-profile test uses a cached device benchmark. It defaults to Original graphics. With `--mixed-graphics` it combines Original, Enhanced and two Remastered configurations and checks that each player sees only their own widescreen view. It checks six peer connections in both directions before and during a race, replaces P4 with a new browser, and verifies synchronization after resuming.
- Recovery replays a verified input history on a new device. Long careers may take minutes to restore. The initial history limit is 2,000,000 simulation ticks per career, about nine hours and fourteen minutes. The creator's encrypted local checkpoint cache can accelerate recovery.
- Desktop WebKit, Chrome's phone-sized viewport and simulated network delays cannot establish actual phone performance or California–Chile latency. Before relying on it for a full career, check physical phones, controller reconnection, cellular networks, real relay access, a sustained hour of play and restoring a backup after changing devices.
