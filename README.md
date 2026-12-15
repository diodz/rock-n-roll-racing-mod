# Rock n' Roll Racing Mod

**Family play with rollback** is available in [Play family.cmd](Play%20family.cmd). Each browser runs the game locally. The private family site can automatically load a verified copy on first use. Choose two to four drivers, mix local and remote seats, and keep personal careers on the creator's device. [Setup, controls and online testing](docs/FAMILY-PLAY.md) · [Private hosting](docs/FAMILY-HOSTING.md)

Play and modify the **USA SNES** game in Chrome or on Windows. Chrome supports up to **four drivers** on one laptop, online or a mix of both. The Windows launcher supports up to two. Both use the same C/C++ core and run without a separate emulator.

The native C/C++ core, launcher, source generators, research notes, and tests are copied into `game/` from [Junior-Jones' static recompilation](https://github.com/Junior-Jones/Rock-N-Roll-Racing-SNES-Static-Recomp). The exact imported revision is recorded in `upstream.json`. This is generated native game code, rather than a fully recovered high-level game engine.

## Play here

1. Double-click **Play in browser.cmd** or open [the local game](http://127.0.0.1:8080/) if the server is already running. Your private browser build opens at the title screen.
2. Press **G** to start. If you hear no sound, click the game or press a key to enable browser audio.
3. Select **New Game**, use Up or Down to choose **1 Player** through **4 Player**, then confirm with **D** or Xbox **A**. **1 Player** stays local. For two to four players, [set up each driver](#race-with-family) before P1 chooses the difficulty. For a first race, try **Rookie**.
4. On **Select Hero**, use **Left / Right** to browse [all 15 drivers](docs/GAMEPLAY.md#choose-a-hero). Olaf is unlocked. Press Left from Snake Sanders to reach Shred. Each local or online player gets a turn, skipping heroes already taken.

**After the browser version is built, you can launch, play and restart without a separate `.sfc` file.** Keep your original cartridge dump for Windows, extraction and verification. On a new host laptop, [build the browser version](#build-the-browser-version) first. Guests need only their invitations.

| Action | Player 1 | Player 2 on the same keyboard |
| --- | --- | --- |
| Start / Select | G / T | Enter / Space |
| Confirm / throttle | D | Z |
| Steer left / right | Left / Right | J / L |
| Move up / down | Up / Down | I / K |
| A / Y / X | F / A / S | X / C / V |
| L / R | E / R | U / O |

**Auto gas starts on for each driver.** Hold the bottom button (Xbox **A**) or your throttle key to coast. Release it to accelerate again. Click the left stick (**L3**) to switch to manual gas, where holding the button accelerates. The same button confirms menu choices in either mode. You can also change this in **Controls** in the local browser, **Settings** on the family site, or **F5 → Controls** in Windows.

In Chrome, press **Esc** to pause. Open **Garage** to save or load one slot in this browser, choose a circuit on your current planet, or adjust human drivers' speed limits. Select **Original** and **Original order** for the standard speeds and schedule. Keep the same browser profile and address to access your save. Press a button on each standard gamepad to enable it.

**Track editor** · [Draw a track](http://127.0.0.1:8080/?editor=tracks) or [try the three-round Frontier Cup](http://127.0.0.1:8080/?cup=frontier). In the local game, open **Garage → Track editor**. On the family site, open **Rules → Race → Track editor**. Select **Load cup → New cup** to start from an empty grid. [Building and sharing a championship](docs/COURSES.md#visual-track-editor)

**Bonus circuit** · [Play Switchback 37 locally](http://127.0.0.1:8080/?track=37) with the server running, or select **Garage → Circuit → Switchback 37** before the next race. The preview shows the start, direction and lap count. This three-lap circuit takes on the current planet's terrain. It repeats until you choose **Original order**, which resumes the regular 36-track schedule. [Course format and tests](docs/COURSES.md)

## Try the new browser graphics

With the local server running, [try Remastered with widescreen racing](http://127.0.0.1:8080/?graphics=remastered&wide=1). In any game open **Garage → Graphics** to choose Original, Enhanced or Remastered. Turn on **Widescreen racing** to show more track on both sides for everyone. Hold **Left Shift** during play to compare the unfiltered view on your own screen.

The [graphics editor](http://127.0.0.1:8095/graphics) lets you draw 6× masters, edit paint masks and check seams across all 36 courses. The [graphics guide](docs/GRAPHICS.md) lists the new art, the parts that still use the original picture and how to preview your changes.

## Build a cup and a racing team

Open [Garage → Gameplay editor](http://127.0.0.1:8080/?editor=rules) in the local browser game or **Rules** on an approved family device. In **Race**, load a schedule from the [track editor](docs/COURSES.md#visual-track-editor) and choose **Points Cup** or **Win Chase**. Use **Fleet** to build cars and **Drivers** to create racers. Save the combination under **Presets** and choose **Use these rules**. The [Phase 5D–5F guide](docs/MOTORSPORT.md) explains seat assignments, scoring, upgrades and saves.

## Explore and change the game assets

On the [family website](docs/FAMILY-HOSTING.md#edit-a-new-online-career), open **Rules** from the game menu on an approved device. Try **Presets → Family → Use these rules** and start a new game. The editor runs in the browser even when the laptop is off.

Double-click **Open asset explorer.cmd** on the host or open the [running explorer](http://127.0.0.1:8095/). Try **Tracks → Chem VI · Track 1 → 2 laps → Save laps → Play with mods**. Visit **Modified** and choose **Restore** to remove a change. **Play in browser.cmd** uses the last rules applied in the browser and your saved display preferences. **Garage → Gameplay editor → Presets → Original → Use these rules** restores the default rules.

To change a desktop asset pack, open the [asset explorer’s gameplay editor](http://127.0.0.1:8095/editor). Try **Family → Apply changes → Play with mods** and start a new game. Each driver gets $50,000 to start and even fourth place earns $4,000. **Original → Apply changes** restores the usual gameplay while keeping other asset edits. Each distinct pack has its own saves. See [presets and settings](docs/ASSETS.md#tune-a-career).

The [asset guide](docs/ASSETS.md) covers first-time setup, replacing portraits, car frames and voice clips, inspecting track layers, and keeping modded saves separate. The explorer needs your imported cartridge and Pillow. The generated library and your edits stay under `.local/`.

## Race with family

Use **Play in browser.cmd** for both shared-screen and online races. The host laptop runs the game and manages setup, invitations, pause and saves. Count only the people who will drive. After you confirm **2 Player**, **3 Player** or **4 Player**, the game opens **Player setup**. Every seat starts as **Local**, and any seat can go **Online**, including P1.

1. Leave anyone sharing the laptop screen on **Local**. Set each person on a separate device to **Online**. For example, if four siblings each play on a phone, choose **4 Player** and set P1 through P4 to **Online**.
2. Select **Copy link** on each online player's row and send that link privately to that person. The guest joins automatically when they open it in a visible browser tab. Tap or click the game for sound.
3. Once every online player has joined, the host selects **Continue**. **P1 chooses the difficulty** on their own device, even when playing online. To change the count before continuing, select **Back** and confirm cancellation of any invitations.
4. Everyone chooses a hero in order. Then everyone buys a car in order. Each driver gets a turn in the garage before every race and selects **Start Race** when ready. Follow the player number in the game.

Each guest gets a full view of their own car. The laptop splits the race view only among local drivers. If everyone is online, the laptop shows P1's full race view for spectators. In a three-person race the computer drives the fourth car.

Each driver has separate points, money, vehicle and upgrades. In groups of three or four, one qualifying driver advances the group. Use **Garage → Save game** on the host to keep every driver's identity and progress. Original passwords replace added drivers with heroes who have the same bonuses. Rejoin with the same player numbers. All careers skip the planet flyover and finish in the Hall of Heroes. See [career details and controls](docs/GAMEPLAY.md#add-a-third-or-fourth-driver-in-the-browser).

## Online play and reconnecting

Choosing **Online** starts or reuses a temporary Cloudflare tunnel to the guest page. It lasts up to two hours, including time spent racing. Each link works once. Unused links expire after 15 minutes or when the tunnel closes, whichever comes first. **Play online.cmd** is optional and starts the tunnel in advance. Guests need no ROM. They use **D** and the arrow keys on their own computers.

Guests can use Chrome on Android or try Safari on iPhone. Tap the gamepad icon, press **Xbox A** to test the controller, then close Controls. The touch overlay hides when the browser detects a controller and returns when it disconnects. Tap **Touch** to switch it yourself. See [phone setup](docs/NETPLAY.md#iphone) for testing limitations.

Keep your game tab visible. If a guest disconnects, the game pauses and prompts the host. Use **Retry** to send a fresh link or switch that player to **Local**. Open **Players** below the game to manage seats or assign local controllers. **Garage → Restart** ends invitations. **Stop online.cmd** closes the tunnel early for everyone. See [online play](docs/NETPLAY.md) for troubleshooting, privacy and tests.

## Build the browser version

[Import your USA SNES game once](#your-game-copy). The first build makes a verified private library at `.local/build/game.rnrlib` and embeds it in the local WebAssembly module. Subsequent builds can reuse the library if the original dump is absent. The [Phase 4 guide](docs/ROM-AUDIT.md) explains how to verify the library and all 36 courses.

Use Node.js 22 or newer and Python 3.12 or newer. The build uses CMake and Ninja from Visual Studio on Windows and Emscripten 7.0.5. Install and activate the SDK using [emsdk](https://github.com/emscripten-core/emsdk) and set `EMSDK` to its root, or install it at `%LOCALAPPDATA%\RockNRollRacingMod\emsdk`. This Windows on Arm setup uses the x64 SDK with `EMSDK_ARCH=x86_64` during installation.

```powershell
npm ci --prefix server
python scripts/web.py build
python scripts/web.py open
```

The build writes the JavaScript loader to `web/build/rnr.js` and the private game engine to `.local/build/rnr.wasm`, outside the web directory. **Keep the local engine, library, ROM and snapshots private. Never stage, publish or send them to guests.** The host [loads the engine over loopback](docs/DEVELOPMENT.md#browser-startup). Guests receive the game stream.

`open` starts or reuses a background server and runs the existing build. Use `python scripts/web.py serve` to run that build in the foreground with Ctrl+C to stop it. `python scripts/web.py run` rebuilds first, so it needs either the private library or the verified import. Online play needs port 8080 and [cloudflared](docs/NETPLAY.md#what-goes-online). For local-only play, use `--port 8081` if 8080 is occupied.

## Build the Windows version

Requirements: Windows 10/11, Python 3.12+, Visual Studio 2022 or 2026 Build Tools with **Desktop development with C++**, a Windows SDK, and **C++ CMake tools for Windows**. First configuration downloads the hash-pinned SDL 3.4.10 dependency; later builds use its local copy. No Python packages are required.

Run from this directory in PowerShell:

```powershell
python scripts/dev.py doctor
python scripts/dev.py configure
python scripts/dev.py build
python scripts/dev.py test
python scripts/dev.py run
```

`build`, `test`, and `run` configure automatically on a fresh checkout. `test` runs 11 ROM-free tests plus a two-player race when an imported ROM or `RNR_ROM` is available. `run` opens the launcher. Without an imported ROM, use Browse ROM. VS Code/Cursor build, test, and run tasks are included.

Build output is under `%LOCALAPPDATA%\RockNRollRacingMod\build\<workspace-id>-localplay\`. Use `doctor` to print the exact path. A directory junction gives CMake a source path without the `&` in this workspace's name. It points at this checkout, so source edits are used directly. The separate build folder leaves earlier launcher sessions, settings and saves in place.

## Your game copy

The source checkout excludes original ROMs, music, graphics and Blizzard Definitive Edition files. To prepare your own USA SNES dump for a browser build or the Windows launcher, run this command from the project folder with your own file path.

```powershell
python scripts/dev.py import-rom "C:\path\to\your\game.sfc"
```

Import checks the cartridge and writes a verified copy to `.local\rom\Rock n' Roll Racing (USA).sfc`. It leaves your original file unchanged. For browser play, [build the game](#build-the-browser-version) after importing. The Windows launcher still reads a separate cartridge file.

- Canonical size: **1,048,576 bytes**.
- SHA-256: `9d721753301278325c851f1843d669a697aed757dcf6495a31fc31ddf664b182`.
- A 512-byte copier header can be removed on import, after validating the remaining bytes.

### Optional checks and Windows launch

```powershell
python scripts/dev.py check-rom "C:\path\to\your\game.sfc"
python scripts/dev.py verify
python scripts/dev.py smoke
python scripts/dev.py run
```

`check-rom` validates a file without importing it. `run` copies the imported file beside the Windows launcher. `verify` checks the game files against the upstream manifests. `smoke` runs a 600-frame headless boot. Both require the supported ROM and are separate from the ROM-free test suite. ROMs, builds, saves, and local settings are ignored by Git.

After import, open the launcher and dismiss the welcome guide. Click **Run** or press **F7**. Press **F4** for career circuit and speed options or **F5** to change either player's controls.

## Modification starting points

See [development notes](docs/DEVELOPMENT.md) for the source map, generated-code constraints and test commands. [Gameplay research](docs/GAMEPLAY.md) covers the first mods, their limits and the experiment with two additional drivers. The Windows launcher draws each game frame over the previous one and paints black only in the margins to prevent flashes. The upstream third-party notices are retained.

## Blizzard's Definitive Edition

The 2021 [Blizzard Arcade Collection](https://www.digitaleclipse.com/games/blizzard) has an enhanced Rock n' Roll Racing with widescreen and four-player local play. No public source release or supported modding SDK was found during setup on October 21, 2026. This workspace therefore uses the available community SNES recompilation; it does not contain or reproduce the Definitive Edition's added content.

## Current verification

On December 12, 2026, the cartridge verifier and all 12 Windows x64 Release tests passed. The browser module matched 21 Windows pictures, race audio and the final instruction count, then replayed 1,110 steps from a snapshot. Both versions matched in a split-screen race with stock settings and with Circuit 2 at 75%.

The expanded roster passed checks for all 15 name recordings, duplicate selection, saved choices and replacement opponents. A Chrome host and three simulated guests selected Shred, Rip, J.B. Slash and Butcher Icebone, bought cars and drove together. All 36 courses reached the starting grid in separate tests.

Chrome on this laptop ran the start of a race with three guest sessions, separate garages, four simultaneous inputs and four independent views. Checks covered simulated gamepads, saving, loading and switching between local and remote seats. Controlled replays tested payouts, upgrades, advancing a division and winning the career. A separate test sent synthetic pictures and controls through the temporary Cloudflare link to three guests. A complete season with four people, physical controllers and play between households still need testing.
