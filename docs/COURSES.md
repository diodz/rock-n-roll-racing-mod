# Phase 5 · Bonus courses for WebAssembly

Switchback 37 is a double chicane with 12 turns, three hills, three terrain hazards and nine pickups. Its three laps use the current planet's surface and opponents. Its route, start, checkpoints and pickup coordinates come from [switchback-37.json](../game/content/switchback-37.json).

For vehicles, driver abilities, race formats and save compatibility, continue with [Phase 5D–5F](MOTORSPORT.md).

## Play

* **Local browser** — With the server running, [open the game with track 37 selected](http://127.0.0.1:8080/?track=37). Start a game as usual. **Garage → Circuit** changes the next race. Choose **Original order** to return to the championship schedule. A quicksave restores its own selection.
* **Family browser** — Choose **Rules → Race → Circuit → Switchback 37** before creating the career. Enter `37=1` in **Track laps** for one lap, then press **Use these rules**. A continuing career keeps its initial rules.

Selecting a circuit repeats it in normal career races. The career advances on its existing schedule. The Windows launcher, the cartridge reference and all 36 original layouts stay unchanged.

## Visual track editor

1. Open **Garage → Track editor** in the local game or **Rules → Race → Track editor** in the family game. The [local editor link](http://127.0.0.1:8080/?editor=tracks) opens the most recently saved cup or a starter layout.
2. Choose **Load cup → New cup** for an empty board. Give the cup and track distinct names if you want to keep older versions. Names start with a letter or number and take up to 31 English letters, digits, spaces or hyphens.
3. Drag or tap along the grid. Connect 16–64 different squares edge to edge. Touching the starting square's edge closes the loop automatically. Roads cannot cross or branch. With a keyboard, move with the arrow keys and use **Enter** or **Space**. Each drag counts as one undo step.
4. Select **Start** to move the line to an empty straight, or **Reverse** to race the other way. Select **Hill**, **Hazard** or **Pickup** and use the marked straights. Place one feature on each straight square, keeping the start clear. Pickup types are cash, charge, repair, slip and damage. **Erase** removes a feature first, then opens the road for redrawing. The engine generates 15 checkpoints and a route for computer drivers.
5. Choose the planet and 1–9 laps for the selected round. **Add round** reuses the current track. **New track** or **Duplicate track** adds another editable layout and another round. Use **Round track** to select any of the 37 built-in tracks or any layout in this cup. Built-in tracks are read-only. Reusing a layout shares edits across its rounds. Removing a round leaves the layout available in **Round track**. Deleting a layout also removes its rounds.
6. Order the races with the arrows. The first race starts at round one. **Save cup** keeps a named copy in this browser. **Use championship** selects the current draft. In the family editor, also press **Use these rules** and start a new career. Local players can switch cups between races. Choose **Original order** to return to the regular schedule.

Each browser holds up to 24 saved cups. **Export cup** downloads a portable `.cup.json` file containing the schedule and every custom layout in the cup, including unused ones. **Import cup** opens a draft. Save it to keep a copy on this device. Clearing site storage removes the library. Local quicksaves and family careers carry their own course definitions. Edits to a saved cup do not rewrite those games.

## 5A · Content registry

Author one versioned JSON file per built-in bonus course in [game/content](../game/content). The catalog generator creates a C initializer for the engine and a small JavaScript catalog for both menus. Each entry has a unique stable ID from 37 to 239. The original 36 retain their IDs. User courses occupy 240 through 247 within each championship. IDs 248 through 254 are reserved. In the circuit selector, 0 means original order, 1 through 4 select a circuit relative to the current planet and 255 selects the active championship.

The browser builds check both generated files against the source. A family invitation carries the selected ID, any lap overrides and the championship when one is selected. All players use the same engine build. The game reads the selected planet's graphics and effects from each device's existing private library. Changing the built-in catalog requires rebuilding both browser targets. The track editor loads user courses directly into the running engine.

## 5B · Layout and gameplay

| Field | Meaning |
| --- | --- |
| `version`, `id`, `name`, `laps` | Version 1, a new ID, up to 31 letters, digits, spaces or hyphens, and 1–9 laps |
| `route` | 16–64 unique cells in driving order on an 8 × 8 grid. Cell number is `8*y+x`. Start on a straight. Consecutive cells must share an edge, including the last and first. |
| `checkpoints` | 15 distinct cells after the start in traversal order |
| `hills` | An unused straight and seven heights from 0 to 4. Begin and end at zero. Change by at most two levels per step. |
| `hazards` | An unused straight, a trigger slot from 1 to 3 and an effect from 1 to 6. Effect 1 follows the current planet. |
| `pickups` | Up to 32 two-tile objects. The left tile starts at x 0–382 and y 0–113 in the rendered map. Kinds are `cash`, `charge`, `repair`, `slip` and `damage`. Both tiles need open road. |

The [course compiler](../game/runtime/rnr_content.c) derives the road shapes, start orientation and AI successors. It validates a complete layout before writing to the current race's working memory. The timed load reads a valid original schedule index. The new layout takes over before the grid and map are built, so extra IDs never index the original schedule. The resolved course ID stays in snapshot memory for rollback.

The [placement pass](../game/runtime/rnr_track.c) suppresses random drops on bonus courses and checks the authored pairs against the live terrain. It commits the pairs together, using the same tile ownership and pickup removal path as normal racing. A failed check leaves the road untouched and increments the placement error counter. Test every new course on all six surfaces before release.

## 5C · Planets and championships

A cup can mix up to eight user tracks and the built-in tracks in 1–12 rounds. Rounds advance on race settlement, carry across divisions and wrap after the final round. In Career mode the original career determines points, shops, opponents and promotion. With Points Cup or Win Chase, the schedule and the winning target are independent. Choosing **Career planet** uses the current location. The six existing planets or any of the following destinations can also be assigned per round.

| Destination | Environment | Terrain and handling |
| --- | --- | --- |
| Aurelia | Emerald rain | Bogmire |
| Helion | Copper dust | New Mojave |
| Vesper | Polar night | NHO |
| Chile Central | Andean sunset | New Mojave |

[Chile Central](http://127.0.0.1:8080/?cup=chile) visits Santiago (3 laps), Valparaíso (2), Valle de Colchagua (3) and Portillo (2). In Family play, open **Rules → Race → Circuit** and choose **Chile Central**, then **Use these rules** and start a new game. Chile Central, Skyline Cup and Frontier Cup stay in the list when another championship is selected. Edited versions with the same name appear separately as **(custom)**. The four routes are editable. On this planet, the course name selects the local scenery, even when you reorder rounds. Other names get landmarks from all four regions.

[Frontier Cup](http://127.0.0.1:8080/?cup=frontier) races Skyline, Solar Bend and Switchback 37 on Aurelia, Helion and Vesper. These bonus destinations share the indicated terrain and physics with the existing planets. The native renderer changes the terrain colors separately from vehicles, items and the HUD. The browser adds a round banner and weather. Original display mode and the performance limiter can turn weather off. Reduced motion suppresses moving particles.

The [browser schema](../web/track-data.js) validates the cup, then encodes an RNS1 packet of bounded course fields. [WebAssembly](../game/runtime/rnr_series.c) independently checks the packet and tests feature placement on all six terrain types before publishing it. A rollback slot carries the round and race status plus a digest of the installed content. An invitation binds the full definitions to the rules fingerprint. Each participant builds the maps locally from their own game library. Only the definitions and settings travel with the cup.

## Verification

After changing a JSON file, run the generator and review both generated files. The browser builds also run the stale-file check.

```powershell
python -B scripts/course_catalog.py
python -B scripts/course_catalog.py --check
python -B -m unittest scripts.test_course_catalog
python -B scripts/dev.py test
python -B scripts/web.py build
python -B scripts/web.py family
node scripts/course-check.mjs
node scripts/family-simulation-test.mjs --single-view --switchback
node scripts/series-check.mjs
node scripts/chile-check.mjs
node scripts/family-simulation-test.mjs --single-view --championship
node server/check-track-editor.mjs
node server/cloudflare/family-stage.mjs
node server/cloudflare/family-preflight.mjs
node server/cloudflare/family-editor-check.mjs
node server/check-family.mjs --worker --race --championship --library --backup
```

The [course check](../scripts/course-check.mjs) runs the actual local and family engines. It checks the default laps, all 18 planet and difficulty grids, two camera views, pickup collection, AI finishes, rollback and returning to original order. A separate solo run uses only controller inputs from startup through the results screen. Add a driving fixture for each new layout.

The series check uses real starting grids for all 12 rounds and accelerates results by supplying finish orders. It separately lets both computer opponents drive six one-lap courses to completion. Browser checks need Playwright, Chrome and the local builds. The family checks use a disposable Worker emulator and temporary browser profiles.

The network simulation uses two independent WebAssembly workers with delayed inputs, interruptions and seat reassignment. Run with `--two` or `--three` for fewer drivers. The [reference audit](ROM-AUDIT.md) independently compares all 36 original tracks. It and the network simulation need the private original import.
