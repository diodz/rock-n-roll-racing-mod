# Asset Explorer

For high-resolution artwork, open **Graphics editor** from the library. [Browser graphics](GRAPHICS.md) covers the 6× editor, masks, review, private packs and track previews. Use **Garage → Graphics → Original** with widescreen off to see the original display.

## Try a two-lap race

1. On the host laptop, double-click **Open asset explorer.cmd**. If the explorer is already running, open [the local library](http://127.0.0.1:8095/).
2. Select **Tracks → Chem VI · Track 1**. Choose **2 laps** and click **Save laps**. The orange dot marks a change.
3. Click **Play with mods**. In the new game tab, press **G**, start a new career and choose the usual drivers. Everyone in that race gets the same lap count. Each later visit to that layout uses the same change.
4. To reverse it, open **Modified**, select the track and choose **Restore**. Start a new game tab to use the updated pack. **Play in browser.cmd** opens the game with its browser preferences. Desktop library edits apply only when you choose **Play with mods**.

The explorer runs only on the host. If you started it from a shortcut, keep its console open while you work. Press **Ctrl+C** there to stop it. The game can keep running after you close the explorer. Other players join through the usual [guest invitations](NETPLAY.md).

## Tune a career

1. Open **Gameplay editor** in the library or go to [the editor on the host](http://127.0.0.1:8095/editor). On a narrow screen, open the menu at the top left.
2. Select **Family** to preview a $50,000 start and race prizes of $15,000, $10,000, $7,000 and $4,000. Family, saved presets and imported files keep your current **Computer drivers** selection. Leave it at **Match game difficulty** to choose the bot level in the game. Try changing a driver's bonuses or a dealer price. **Reset** restores the original values for the selected group. **Discard** returns the whole preview to the last applied settings.
3. **New preset** saves a named copy on this computer. **Export** downloads the preview as JSON, including any custom drivers, converted portraits and voice clips. **Import** previews an exported file up to 192 KiB. Saving, deleting, importing or selecting a preset leaves the running game and applied settings alone.
4. Choose **Apply changes → Play with mods** and start a new career. Starting cash applies only at the beginning of a career. The host runs the same settings for all local and online players. An already open game keeps its old settings. In a separate editor tab, reload before making further edits.
5. To switch back, choose **Original → Apply changes** and reopen the game. Other asset edits stay in place. Keep a copy of each preset and its other asset edits to return to the same save.

| Section | What changes |
| --- | --- |
| Economy | Starting cash and four place prizes in $1,000 steps. Each driver must be able to afford at least one of the Dirt Devil, Marauder and Air Blade on Chem VI. Fourth place pays the wallet without a fourth podium card. The browser also shows a payout notice. |
| Vehicles | Dealer price, top speed, acceleration, tire grip, cornering and jump for each of the five cars. Performance values use game units. Speed including driver and engine bonuses caps at 48, the game's nitro limit. |
| Upgrades | Prices for parts and extra equipment charges. Each upgrade level gives the displayed total bonus over the base car. Armor sets total health, including after repairs. A higher level must keep or increase each effect. |
| Drivers | Independent [speed, acceleration, cornering and jump bonuses](GAMEPLAY.md#choose-a-hero) for the 15 built-in drivers and up to eight [custom drivers](#create-a-driver). Custom drivers can also have a pickup ability. |
| Difficulty | Match the menu choice or fix computer performance at Rookie, Veteran or Warrior. The game's menu still controls career progression. Four human drivers fill every seat. Each planet has separate solo and multiplayer qualifying targets in 100-point steps. |

Named presets live in `.local/mods/presets.json`. Applied gameplay changes live in `.local/mods/overrides/gameplay/settings.json`. The editor creates both files as needed. Rebuild older game binaries once to add support. Editing settings after that requires no rebuild or new extraction.

## Create a driver

1. On the laptop choose **Gameplay editor → Drivers → Add driver**. On an approved family device choose **Rules → Drivers → Add driver** before starting a career.
2. Enter a unique **Driver name** up to 15 characters and a **Home planet** up to 10. The game uses uppercase letters, digits, spaces, periods, apostrophes and hyphens. Each field needs a letter or digit. New drivers start on **Earth**. Select Hero uses the same rotating Earth as Snake Sanders for custom home names, with two special views. **California** shows the Golden Gate Bridge at sunset and **Caribbean** shows a palm island and sailboat. The name on the card stays as entered. **Computer role** separately controls [when the computer races as this driver](GAMEPLAY.md#choose-a-hero).
3. Keep the helmet or choose **Upload portrait** for a JPEG, PNG or WebP image up to 12 MiB. Adjust the crop before leaving the card. The editor converts the crop to a 64 × 64 portrait and a 128 × 128 HD version with the same 15 colors plus transparency. **Use helmet** clears the uploaded portrait.
4. Optionally **Upload voice** with a recording of the name, up to 4 MiB and 30 seconds. Try WAV or MP3. The game uses up to 0.81 seconds. Adjust **Start (ms)** for longer clips. The editor automatically levels each new excerpt and softens peaks. **Play voice** previews the compressed sample. Existing presets keep their recordings until you replace them. Without a recording, the announcer skips the name and keeps the shared commentary.
5. Choose **Driver ability**. **Pit Crew** restores up to 2 HP when you collect cash or a charge. **Reserve** restores an X charge when you collect cash or a repair. **None** keeps the original behavior. The ability applies to a human driver only.
6. Adjust **Top speed** (0–4), **Acceleration** (0–1.5), **Cornering** (0–3) and **Jump** (0–2) in the same points shown on **Select Hero**. Each slider step adds one unit to the underlying car stat. A full acceleration point takes 16 steps and a jump point takes 8. [Driver bonuses](GAMEPLAY.md#choose-a-hero) explains the conversion. Choose **Done** to close the card. Click the driver's portrait to edit or **Remove driver**. Save a preset to keep a copy before replacing your roster.

**In the local browser**, use **Garage → Gameplay editor → Drivers**, then **Use these rules** to restart with your roster. Save a named preset to retain your [vehicles, cup and game mode](MOTORSPORT.md) too.

**In the desktop asset explorer**, choose **Apply changes → Play with mods → New Game**. A changed pack has its own save slot. To resume an earlier save, restore the identical roster, tuning and asset edits, reopen **Play with mods** in the same browser profile and choose **Garage → Load save**.

**On the family site**, choose **Use these rules** and start a new game. You can also transfer a laptop draft through **Family site address → Play online**. Confirm the destination before sharing. Invitation previews show the names. Joining downloads the converted portraits and clips automatically. Keep exported files and links private. [Family careers](FAMILY-PLAY.md#rules-and-careers) retain their saved roster.

**Original** restores the 15 built-in drivers and default tuning, including **Match game difficulty**. The ordinary browser game starts here unless you applied other rules. **Play with mods** opens the active desktop pack.

In either browser game, **Family** loads the shared drivers, starting cash and prizes while preserving the current race mode, course, laps, speed, fleet and computer difficulty. Open **Presets** to load the optional private roster. The laptop browser reads it from `.local/family/presets/family-team-v1.json`. The desktop explorer uses the **Family Team** entry in its saved library. Without a shared roster, **Family** keeps your current drivers. Choose **Apply changes** in the desktop explorer or **Use these rules** in the browser game.

## Find and edit files

Press **/** to search across categories. A driver's **Related assets** include their announcer recording, name and source resources. Use **Export** to get the selected file, edit a copy and choose **Replace**. **Original** and **Modified** compare the files. **Undo** switches to the preceding revision of that item during the current editing session. **Restore** removes the override. Keep your own backup of edits you want to reuse.

**321 library entries support replacements** alongside the gameplay settings. The game loads the pack on startup. An existing game tab keeps the pack it loaded. There is no need to recompile the game after an edit.

| What you can change | Accepted replacement |
| --- | --- |
| 15 driver and boss portraits | A single 64 × 64 PNG with up to 15 opaque colors and transparency. Colors round to the SNES 5-bit channels. Rip and Shred have separate palettes but share one pixel pattern. Changing its shape affects both. |
| 225 car frames and 5 shared crash frames | A single 48 × 48 PNG in the exported frame palette. Keep the original indexed slots if possible. Paint-dependent colors vary in the game. One source frame can be mirrored or used for several headings. |
| 40 announcer clips | Mono 16-bit PCM WAV at 8,988 Hz with exactly the original sample count shown in the inspector. Trim or pad to length. The game uses BRR compression, so new recordings can sound different after conversion. |
| 36 career track layouts | Choose 1–9 laps or export the layout JSON and change only `laps` to an integer. The same layout may occur more than once in a schedule. |

PNG pixels must be fully transparent or fully opaque. A replacement file can be at most 2 MiB. Validation runs before the explorer replaces an edit or its pack. An import that produces the original game data clears that edit. Use **Modified** to check what will be included.

**Saves follow the exact pack.** Every distinct nonempty pack has a separate browser quick save and separate Windows snapshot slots. Even a small edit can make earlier progress appear absent. Recreate the same pack to reopen its saves. With no effective edits, the game uses the usual original save. Keep the same browser profile and host address.

## What is in the library

The explorer groups related files into 1,106 entries in the verified USA build. Use **Additional files** for related exports and **Source and details** for the local path, identifiers and checksums. For items such as music and tracks, **Export** saves the original program or layout. **Export preview** or **Export map** saves the rendered version.

| Folder under `.local/assets/` | Contents |
| --- | --- |
| `characters/` | Indexed portrait PNG, palette JSON, name, role, bonuses, voice and source links per driver |
| `vehicles/`, `effects/` | Five models, dealer art, paint options, racing sheets, frame files, shared crash sprites, orientation and mirror lookups. **Rotate** previews 32 headings using the original frames and default paint. |
| `planets/`, `tracks/` | Six planet tilesets, 72 scheduled races across 36 distinct layouts, six recorded demo input streams, layer maps, minimaps, logic records and diagrams |
| `interface/`, `cinematics/`, `equipment/` | Tile sheets, fonts, static menu and scene compositions, 55 palette entries, part icons and other artwork. Static images omit runtime overlays and palette changes. |
| `audio/` | Original banks and sequences, BRR samples, 40 voice WAVs, five 30-second music previews, 38 instrument slots and 32 sound commands. Twenty commands have standalone audio. Some slots stop or control playback, share samples or depend on the announcer stream. Listening labels are descriptive. |
| `text/`, `gameplay/` | 229 text slots including aliases, suffixes and an unassigned slot, vehicle stats, stock, prices, upgrades, opponents, driver bonuses, qualifying scores and schedules |
| `originals/`, `unknown/` | Compressed and decoded data for 187 resources, raw tables, frame and bank data and 130 unresolved ranges kept byte for byte |

For **Tracks**, switch the image selector between full map, minimap, terrain, foreground, route and collision. Expand the preview for fine detail. The route marks checkpoints and local computer-driver targets. Branches can leave gaps. Collision colors represent a static cell response before speed and height checks. The initial objects in `map.json` reflect the starting grid. `logic.json` describes elevations, trigger areas, candidate respawn locations and fields that still need interpretation.

The gameplay tables in the library show the original values. Use the editor to change supported fields. Music, text and track geometry remain available for inspection and export. `coverage.json` accounts for all 1,048,576 cartridge bytes in disjoint ranges, including instructions and 44,166 unresolved bytes. The [Phase 4 dependency audit](ROM-AUDIT.md) measures runtime reads and records additional source evidence separately. `manifest.json` links files and SHA-256 checksums to stable asset IDs. The catalog also contains multiple views of the same source data.

## Setup on another host

[Import the verified USA cartridge](../README.md#your-game-copy) and [build the browser version](../README.md#build-the-browser-version) from this revision. Run these commands from the project root in PowerShell.

```powershell
python -m pip install -r scripts/asset-requirements.txt
python scripts/assets.py extract
python scripts/assets.py verify
python scripts/assets.py explore
```

**Extract game assets.cmd** refreshes the library. **Open asset explorer.cmd** also extracts on first use. The first run takes longer because it builds the audio preview helper and captures the starting grids. The verified full library occupies about 56 MiB. Leave extra space for the staging copy and local build cache.

The extractor needs Python 3.12 or newer and Pillow. It uses the [Windows C++ build tools](../README.md#build-the-windows-version) for song and sound previews. Without that toolchain it still exports the programs and samples. The extractor builds the terrain, minimaps and starting grids directly from your verified local game data. Node and the private browser build provide an optional comparison. Without that comparison, `verifiedAgainstSnapshot` in each track's `logic.json` is false. The [Phase 4 track audit](ROM-AUDIT.md#independent-course-decoding) compares every track with freshly rendered WebAssembly graphics.

## Private files and manual edits

Keep `.local/`, `.cache/`, the private WebAssembly build, extracted files, screenshots, saves and packs out of source control and public web directories. The explorer listens on `127.0.0.1` and accepts changes only from its own page. The laptop game reads a fixed local pack. [Streaming guests](NETPLAY.md) receive the resulting picture and sound. Family site participants run the game locally with the creator's shared rules and custom drivers.

- Treat `.local/assets/` as generated originals. Extraction builds and checks a new library before switching directories. If it finds a changed or extra file, move that file to a private working folder before retrying.
- For manual edits, mirror the original relative path inside `.local/mods/overrides/`. For example, place an edited portrait at `.local/mods/overrides/characters/snake-sanders/portrait.png`. Only editable files belong there. Browser downloads can have a prefixed filename. **Replace** handles naming for you.
- **Play with mods.cmd** validates and builds `.local/mods/active.rnrpack` before opening the browser game. The original cartridge stays unchanged. Back up the overrides to recreate your pack. If a manual file is invalid, move it out of the overrides folder and rebuild.

| Command | Result |
| --- | --- |
| `python scripts/assets.py scan` | Write the cartridge range report to `.local/asset-scan.json` |
| `python scripts/assets.py verify` | Check the range map, file hashes, resource data, catalog links, editable round trips and current overrides |
| `python scripts/assets.py explore --port 8096 --no-browser` | Run on an alternate local port without opening a tab |
| `python scripts/assets.py pack` | Validate all overrides and write a deterministic pack |
| `python scripts/assets.py play` | Rebuild the pack and open the browser game on port 8080 |
| `python scripts/assets.py play --native` | Rebuild the pack and start the Windows launcher with it. Click **Run** or press **F7**. |

## Implementation and checks

`RNRPACK1` has an eight-byte magic followed by a little-endian 32-bit entry count. Each entry has a 32-bit kind, ID and payload length, then the payload. Kinds 1–4 are portrait resources, frame blocks, voice blocks and career lap counts. The core checks IDs, sizes, duplicates, BRR end flags, lap limits and trailing bytes before applying any changes. The pack cannot specify an arbitrary memory address. Frame and voice substitutions affect a private in-memory copy. Portraits are applied after the original decoder finishes. The lap hook runs when the career loads a layout.

Kind 5, ID 1 holds one 152-byte gameplay profile. The field order and limits live in `scripts/assetlib/gameplay.py` and `game/runtime/rnr_gameplay.c`. Each byte holds one value, with money in thousands and qualifying points in hundreds. The compiler omits a profile equal to the original. The runtime validates the entire pack before changing its in-memory tables. The browser also reads the validated profile for the third and fourth wallets, garage and payouts.

Kind 6 adds up to eight custom drivers with consecutive IDs 15–22. A roster can load without a kind 5 entry. A driver with no ability omits the optional `ability` field so earlier presets produce exactly the same bytes.

| Payload bytes | Contents |
| --- | --- |
| 0–24 | Name (15 bytes) and home planet (10 bytes) in space-padded ASCII |
| 25 | Low nibble holds role 0 for player only, 1–6 for planet bosses, 7 for Rip or 8 for Shred. Bits 4–6 hold ability 0 for none, 1 for Pit Crew or 2 for Reserve. Bit `0x80` indicates an HD portrait. |
| 26–29 | Speed, acceleration, jump and cornering |
| 30–2109 | 2,048 bytes of tiled 4-bit pixels and a 32-byte palette |
| From 2110 | Optional 8,988 Hz BRR clip in 9-byte blocks up to 4,095 bytes, with END only on the last block |
| Last 8,192 bytes if flagged | 128 × 128 portrait after the clip, in row order with the left pixel in each high nibble |

The Python unit tests use synthetic inputs. The remaining checks use the local builds. The optional browser checks need Playwright and Chromium as described in [netplay testing](NETPLAY.md).

```powershell
python -m unittest scripts.assetlib.test_assets scripts.assetlib.test_audio scripts.assetlib.test_tracks scripts.assetlib.test_gameplay
python scripts/assets.py verify
python scripts/dev.py test
npm test --prefix server
node scripts/runtime-pack-test.mjs
node scripts/gameplay-runtime-test.mjs
node scripts/browser-gameplay-test.mjs
node server/check-pack.mjs
node server/check-editor.mjs
node scripts/web-test.mjs
node scripts/web-test.mjs --menus --voices
node scripts/roster-test.mjs
node scripts/roster-test.mjs --creator
node scripts/custom-voices-test.mjs
```
