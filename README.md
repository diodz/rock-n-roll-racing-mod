# Rock n’ Roll Racing 2

Play the USA SNES game with up to four drivers in a browser or two in the Windows launcher. The browser editions support split-screen racing, custom drivers, vehicle designs and championships. You need your own [supported game copy](#your-game-copy) for local setup.

| How you want to play | Start here | Where progress lives |
| --- | --- | --- |
| Run the game on each device with rollback | [Play family.cmd](Play%20family.cmd) for this computer or a [private Family site](docs/FAMILY-HOSTING.md) for separate devices | Automatic saves in the creator’s browser |
| Play on one laptop or stream its picture to guests | [Build the browser version](#build-the-browser-version), then [Play in browser.cmd](Play%20in%20browser.cmd) | One manual save in the host’s browser |
| Play locally with one or two players on Windows | [Build and run the Windows launcher](#build-the-windows-version) | Separate Windows saves |

**Joining by invitation?** Open the private link in your usual browser. Family guests review the settings and choose **Join race**. The site may ask for a game file. Streamed guests connect directly and need only the link.

## Career length

New careers have **one division per world**, including both Original and Family in the browser. The standard schedule visits each track twice, with stronger opponents on the second visit. The browser garage shows your world, next race and qualifying score. Once you qualify, you can use the planet icon to travel early. Missing the target at the end of a world gives you another attempt with your cars and money.

| Difficulty | Worlds | Different tracks | Scheduled races |
| --- | ---: | ---: | ---: |
| Rookie | 3 | 15 | 30 |
| Veteran | 5 | 29 | 58 |
| Warrior | 6 | 36 | 72 |

Existing careers keep their previous schedule. Points Cup, Win Chase and Versus keep their own rules.

## Race with Family

1. On a fresh checkout, install the [browser build tools](#browser-build-tools). Double-click **Play family.cmd** and keep the terminal open. It installs missing server dependencies, builds the Family engine if missing and opens the setup link. Return to [port 8096](http://127.0.0.1:8096/) in the same browser profile.
2. Choose **Select game file** and load your USA dump or the private `.local/build/game.rnrlib` from an embedded build. Keep the tab visible for the speed test. **Local invitations work only on this computer.** Use separate browser profiles to test them, or use a [hosted Family site](docs/FAMILY-HOSTING.md) for phones and other computers.
3. Press **G** or **Start**, choose **New Game**, then confirm the player count with **D** or Xbox **A**. Solo play stays local. For two to four players, name the career and choose **Local** for drivers on your screen. Send each **Online** driver a private link. Use **Share one screen** for several drivers on one remote device.
4. Once everyone joins, choose **Continue**. P1 picks the difficulty. Take turns choosing heroes and buying cars. Keep the creator connected and all game tabs visible.

Resume from **Careers → Continue** on the creator’s browser. Before switching devices or site addresses, use **Export latest** and keep the passphrase and backup safe. See [Family controls, reconnecting and backups](docs/FAMILY-PLAY.md).

## Play on the host laptop

1. [Build the browser version](#build-the-browser-version) once. Double-click **Play in browser.cmd** or open [the local game](http://127.0.0.1:8080/) if the server is already running. Your private browser build opens at the title screen.
2. Press **G** to start. If you hear no sound, click the game or press a key to enable browser audio.
3. Select **New Game**, use Up or Down to choose **1 Player** through **4 Player**, then confirm with **D** or Xbox **A**. **1 Player** stays local. For two to four players, [set up each driver](#stream-to-guests) before P1 chooses the difficulty. For a first race, try **Rookie**.
4. On **Select Hero**, use **Left / Right** to browse [all 15 drivers](docs/GAMEPLAY.md#choose-a-hero). Olaf is unlocked. With the default roster, press Left from Snake Sanders to reach Shred. Each local or online player gets a turn, skipping heroes already taken.

Open **Garage → Save game** to keep your progress. Return with the same browser profile and address. Family careers and this save slot are separate.

## Stream to guests

In **Play in browser.cmd**, choose two to four players. Leave laptop drivers on **Local**. Set remote seats to **Online**, select **Copy link** for each and send each link privately. Any driver can be remote, including P1. Once everyone joins, the host chooses **Continue** and P1 selects difficulty.

The laptop runs the simulation and sends each guest their own race view. Choosing **Online** starts a temporary Cloudflare tunnel. **Play online.cmd** starts it in advance and **Stop online.cmd** closes it. See [stream setup, link expiry and recovery](docs/NETPLAY.md) for the required cloudflared installation and network limits.

## Browser controls

Use the Player 1 keys for your first local driver, even if assigned P3 or P4 online. See [all four Family keyboard layouts](docs/FAMILY-PLAY.md#controls-and-display).

| Action | Player 1 | Player 2 on the same keyboard |
| --- | --- | --- |
| Start / Select | G / T | Enter / Space |
| Confirm / throttle | D | Z |
| Steer left / right | Left / Right | J / L |
| Move up / down | Up / Down | I / K |
| A / Y / X | F / A / S | X / C / V |
| L / R | E / R | U / O |

**Auto gas starts on for each driver.** Hold the bottom button (Xbox **A**) or your throttle key to coast. Release it to accelerate again. Click the left stick (**L3**) to switch to manual gas, where holding the button accelerates. The same button confirms menu choices in either mode. You can also change this in **Controls** in the local browser, **Settings** on the family site, or **F5 → Controls** in Windows.

In the laptop game, press **Esc** to pause. Open **Garage** to save or load one slot in this browser, choose a circuit on your current planet, or adjust human drivers' speed limits. Select **Original** and **Original order** for the standard speeds and schedule. Keep the same browser profile and address to access your save. Press a button on each standard gamepad to enable it.

## Customize a race

Open **Rules** in Family or **Garage → Gameplay editor** on the laptop. Choose **Use these rules** before starting a new game. Existing Family careers keep their saved rules.

- **Race** controls the schedule, lap counts, [jet-assisted shortcuts](docs/GAMEPLAY.md#jet-assisted-shortcuts) and the choice of Career, Points Cup or Win Chase.
- **Fleet** lets you build vehicles and assign them to seats. **Drivers** lets you [add racers](docs/ASSETS.md#create-a-driver) with portraits, bonuses and voice clips. [Race formats and team setup](docs/MOTORSPORT.md) explains scoring and upgrades.
- **Presets** saves combinations for reuse. **Original** restores the default rules and roster. On an approved Family device, **Family** follows the [shared settings](docs/FAMILY-HOSTING.md#shared-family-settings).

**Track editor** · [Draw a track](http://127.0.0.1:8080/?editor=tracks) or [try the three-round Frontier Cup](http://127.0.0.1:8080/?cup=frontier). In the local game, open **Garage → Track editor**. On the family site, open **Rules → Race → Track editor**. Select **Load cup → New cup** to start from an empty grid. [Building and sharing a championship](docs/COURSES.md#visual-track-editor)

**Bonus circuit** · [Play Switchback 37 locally](http://127.0.0.1:8080/?track=37) with the server running, or select **Garage → Circuit → Switchback 37** before the next race. The preview shows the start, direction and lap count. This three-lap circuit takes on the current planet's terrain. It repeats until you choose **Original order**, which resumes the regular 36-track schedule. [Course format and tests](docs/COURSES.md)

## Laptop graphics

With the local server running, [try Remastered with widescreen racing](http://127.0.0.1:8080/?graphics=remastered&wide=1). In the laptop game open **Garage → Graphics** to choose Original, Enhanced or Remastered. Turn on **Widescreen racing** to show more track on both sides for everyone. Hold **Left Shift** during play to compare the unfiltered view on your own screen.

The [graphics editor](http://127.0.0.1:8095/graphics) lets you draw 6× masters, edit paint masks and check seams across all 36 courses. The [graphics guide](docs/GRAPHICS.md) lists the new art, the parts that still use the original picture and how to preview your changes.

## Explore and change the game assets

Double-click **Open asset explorer.cmd** on the host or open the [running explorer](http://127.0.0.1:8095/). Try **Tracks → Chem VI · Track 1 → 2 laps → Save laps → Play with mods**. Visit **Modified** and choose **Restore** to remove a change. **Play in browser.cmd** uses the last rules applied in the browser and your saved display preferences. **Garage → Gameplay editor → Presets → Original → Use these rules** restores the default rules.

To change a desktop asset pack, open the [asset explorer’s gameplay editor](http://127.0.0.1:8095/editor). Try **Family → Apply changes → Play with mods** and start a new game. Each driver gets $50,000 to start and even fourth place earns $4,000. **Original → Apply changes** restores the usual gameplay while keeping other asset edits. Each distinct pack has its own saves. See [presets and settings](docs/ASSETS.md#tune-a-career).

The [asset guide](docs/ASSETS.md) covers first-time setup, replacing portraits, car frames and voice clips, inspecting track layers, and keeping modded saves separate. The explorer needs your imported cartridge and Pillow. The generated library and your edits stay under `.local/`.

## Browser build tools

Use Node.js 22 or newer and Python 3.12 or newer. The build uses CMake and Ninja from Visual Studio on Windows and Emscripten 7.0.5. Install and activate the SDK using [emsdk](https://github.com/emscripten-core/emsdk) and set `EMSDK` to its root, or install it at `%LOCALAPPDATA%\RockNRollRacingMod\emsdk`. This Windows on Arm setup uses the x64 SDK with `EMSDK_ARCH=x86_64` during installation.

Run commands from the repository root in PowerShell. Both launchers reuse existing builds. After changing native code, rebuild the target you use.

### Family engine

```powershell
npm ci --prefix server --ignore-scripts
python scripts/family-release.py
node server/family/server.mjs --open
```

The local Family server uses the hosted engine and selects a recovery version for older careers. A first build needs a full Git checkout to reproduce the historical releases. The launcher verifies existing files before rebuilding missing engines. Each browser loads its own verified library at play time. See [Family hosting](docs/FAMILY-HOSTING.md) for device approval and optional automatic loading.

## Build the browser version

[Import your USA SNES game once](#your-game-copy). The first build makes a verified private library at `.local/build/game.rnrlib` and embeds it in the local WebAssembly module. Subsequent builds can reuse the library if the original dump is absent. The [Phase 4 guide](docs/ROM-AUDIT.md) explains how to verify the library and all 36 courses.

```powershell
npm ci --prefix server
python scripts/web.py build
python scripts/web.py open
```

The build writes the JavaScript loader to `web/build/native/rnr.js` and the private game engine to `.local/build/native/rnr.wasm`, outside the web directory. **Keep the local engine, library, ROM and snapshots private. Never stage, publish or send them to guests.** The host [loads the engine over loopback](docs/DEVELOPMENT.md#browser-startup). Guests receive the game stream.

For a laptop quicksave from an older build, open **Garage** in the same browser profile and look for the older save option. If its engine is missing, run `python scripts/web.py recovery` once. New games and continuations of older saves have separate slots. The original save stays intact.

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

`build`, `test`, and `run` configure automatically on a fresh checkout. `test` runs ROM-free tests plus a two-player race when an imported ROM or `RNR_ROM` is available. `run` opens the launcher. Without an imported ROM, use Browse ROM. VS Code/Cursor build, test, and run tasks are included.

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

## Development and verification

The project builds on [Junior-Jones’ SNES static recompilation](https://github.com/Junior-Jones/Rock-N-Roll-Racing-SNES-Static-Recomp). [upstream.json](upstream.json) records the imported revision. New browser games run in WebAssembly from the intro through the championship, including local Versus, music, effects and commentary. Family and the private laptop launcher share the native game and audio code. Older saves can load their matching engine on demand. See the [runtime guide](docs/FAMILY-RUNTIME.md) and [performance measurements](docs/PERFORMANCE17.md).

With the Family releases, laptop recovery build and private library present, check historical menu rendering and portrait overlays from the repository root.

```powershell
node --test scripts/menu-pixels.test.mjs scripts/portrait-scenes.test.mjs
```

- [Development notes](docs/DEVELOPMENT.md) cover the source tree, generated code and broader validation.
- [Library and course audit](docs/ROM-AUDIT.md) explains the private data format and checks for all 36 original tracks.
- [Family verification and limits](docs/FAMILY-PLAY.md#verification-and-limits) separates automated checks from physical controller, phone and real network testing.
