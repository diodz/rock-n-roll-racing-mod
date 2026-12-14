# Phase 5 · Bonus courses for WebAssembly

Switchback 37 is a double chicane with 12 turns, three hills, three terrain hazards and nine pickups. Its three laps use the current planet's surface and opponents. Its route, start, checkpoints and pickup coordinates come from [switchback-37.json](../game/content/switchback-37.json).

## Play

* **Local browser** — With the server running, [open the game with track 37 selected](http://127.0.0.1:8080/?track=37). Start a game as usual. **Garage → Circuit** changes the next race. Choose **Original order** to return to the championship schedule. A quicksave restores its own selection.
* **Family browser** — Choose **Rules → Race → Circuit → Switchback 37** before creating the career. Enter `37=1` in **Track laps** for one lap, then press **Use these rules**. A continuing career keeps its initial rules.

Selecting a circuit repeats it in normal career races. The career advances on its existing schedule. The Windows launcher, the cartridge reference and all 36 original layouts stay unchanged.

## 5A · Content registry

Author one versioned JSON file per additional course in [game/content](../game/content). The catalog generator creates a C initializer for the engine and a small JavaScript catalog for both menus. Each entry has a unique stable ID from 37 to 255. The original 36 retain their IDs. In the circuit selector, 0 means original order and 1 through 4 select a circuit relative to the current planet.

The browser builds check both generated files against the source. A family invitation carries the selected ID and any lap overrides. All players use the same engine build, which includes the course definitions. The game reads the current planet's graphics and effects from each device's existing private library. Adding a course requires rebuilding both browser targets. The editor lets players select courses and change laps. Route authoring uses JSON.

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
```

The [course check](../scripts/course-check.mjs) runs the actual local and family engines. It checks the default laps, all 18 planet and difficulty grids, two camera views, pickup collection, AI finishes, rollback and returning to original order. A separate solo run uses only controller inputs from startup through the results screen. Add a driving fixture for each new layout.

The network simulation uses two independent WebAssembly workers with delayed inputs, interruptions and seat reassignment. Run with `--two` or `--three` for fewer drivers. The [reference audit](ROM-AUDIT.md) independently compares all 36 original tracks. It and the network simulation need the private original import.
