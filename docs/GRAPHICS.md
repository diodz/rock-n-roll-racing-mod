# Browser graphics

[Try Remastered with widescreen races](http://127.0.0.1:8080/?graphics=remastered&wide=1) while the game server is running. If the server is stopped, double-click **Play in browser.cmd** first. The Windows game keeps its existing display.

## Choose a picture

**Garage → Graphics** changes the current game. The initial setting is Original with widescreen off. The browser remembers changes on this device. The preview link above requests both options for that launch. Open [the normal game address](http://127.0.0.1:8080/) to start with saved preferences.

| Mode | What changes |
| --- | --- |
| Original | The original 2D picture. Turn off widescreen too for the stock one- and two-player views. |
| Enhanced | WebGL 2 smooths diagonal pixel edges and applies optional sharpening and CRT scanlines. |
| Remastered | Adds the HD dashboard, new menu lettering, built-in art, scene lighting and locally saved replacements to the filtered picture. |

Hold **Left Shift** during play or hold **Hold for original** in Graphics to compare the unfiltered camera locally. The comparison retains the camera width and any gameplay mods. It leaves online video alone. If WebGL 2 fails, the raw canvas stays available. A restored context rebuilds the display.

Remastered keeps the original equipment icons beside the HD counts unless you supply a replacement HUD sheet. When you collect cash, armor or charges, a message appears below the icons in your own view for about a second. A new pickup replaces the previous message. The stock one- and two-player views keep their original messages and counts.

**Resolution** selects automatic, 2×, 4× or 6×. Automatic follows the size of each player's on-screen view. **Performance** caps rendering at 2× and simplifies the effects. **Quality** permits the requested resolution. With **Automatic** performance, slow race frames lower the resolution cap and sustained faster frames raise it again. Remastered menus keep their display resolution even at 30 fps. Try 2× first on a slower computer or with four local cameras.

In Remastered mode, **Effects** controls [lighting and scenery](#phase-6--lighting-shadows-and-scenery). **Reduced motion** stops the added scenery animation and particle trails. **Reduced flashes** suppresses the added weapon and impact light and dims sparks. The original game's own flashes and animation remain.

## Race with family

**Widescreen racing** adds 43 logical pixels on each side of the original 256 × 224 view. Each racer gets the same 342 × 224 area displayed at 16:9. The original camera center, vertical track area and vehicle positions stay in game units. Menus return to 4:3. Two to four local seats share the laptop. Each online seat receives only its own race picture.

On the **Family website**, each browser runs the race and draws its own view, including Remastered terrain. Quality and reduced motion are local display choices. They have no effect on the shared race.

With **laptop streaming**, the host composites HD art before encoding. On a phone, **Controls → Graphics** applies a display filter to the received video. Guests cannot change the field of view or access the library. The stream uses 24 kHz mono audio and variable JPEG video up to about 30 frames per second. Adaptive guests can receive 256 × 224, 384 × 336 or 512 × 448 classic frames and 256 × 168, 480 × 270 or 640 × 360 wide frames. Display aspect is independent of encoding size. Older guests receive a letterboxed classic frame in widescreen races.

## Draw and test a master

1. Double-click **Open asset explorer.cmd** and open the [Graphics editor](http://127.0.0.1:8095/graphics). It starts on **Race frames → Dirt Devil → Frame 06**. Select **6× study** to see an optional side-view concept in nine colors. **Back to frame** returns to the actual asset.
2. Choose a category, group and item. Filter by draft or review state. **Rotate** plays the 32 flat headings with the game's mirror flags. **Tile seams** repeats a tile. In Terrain or Track decals, scroll down to the track map. Click a tile, choose another course, or step through all its occurrences. The inset shows a 17 × 5 neighborhood at master size.
3. Select **Edit pixels**. Use the pen, eraser, color sampler, brush size, pan and zoom. Arrows move the cursor and Enter applies the tool. Undo and redo affect strokes while the editor is open. **Discard** leaves the saved master alone.
4. **Save as draft** stores the art locally. For an external editor use **Export template**, paint a transparent PNG at the displayed size and use **Import master**. Use a single, nonanimated PNG with at most 8 bits per channel and 40 MiB. A 48 × 48 frame takes a 288 × 288 master. An 8 × 8 terrain tile takes a 48 × 48 master.
5. For vehicle paint, import or edit a same-size mask after saving the master. White marks paintable areas. Black and transparent leave pixels unchanged. An external master upload clears its prior mask. In-editor painting preserves it. A new edit reopens the draft.
6. **Play with mods** opens a fresh Remastered tab with the current gameplay and graphics packs. Drafts are visible in Remastered. **Mark reviewed** records your assessment. The progress bar counts only private reviewed entries. Built-in work and previews do not count toward that total.
7. **Restore** removes the selected private replacement. **Undo** exchanges the current and previous saved versions for that item, including its mask and review state. This single saved undo survives a restart. Reload after changes in another tab. Reopen the game to pick up edits.

Artwork is clipped to visible source pixels to protect overlapping cars, signs, bridges, labels and animated objects. Transparent replacement pixels retain the game layer. Paint inside the original silhouette. Altering a tile affects its uses on that planet, including mirrored and palette-swapped occurrences. Check the actual game in addition to the editor.

## Current art coverage

The verified library has **6,080 graphics references**. These include shared tiles, sheets and individual images made from those sheets. This count measures the catalog, not the number of completed drawings.

| Area | Built in now | Remaining work |
| --- | --- | --- |
| Vehicles | 6× models for the dealer and Fleet cars, including turning, ramps and jumps | Keep future models aligned with existing footprints. |
| Drivers | Placement and visibility checks for the 15 selectable portraits | Redraw the portraits and their other appearances. |
| Tracks | Material coverage for all 5,688 terrain tiles, 896 hand-detailed scenery and barrier tiles, 24 surface accents and 60 planet-specific decal halves | Review any new tiles added to the library and check changes to custom palettes in motion. |
| Weapons and damage | Projectiles, boost flames, debris, smoke, five crash stages, timed blasts and grapple cables | New weapons need their own art and visibility checks. |
| Dashboard and menus | HD race signals, placement, armor, charges, pickups, menu labels, vehicle displays, garage and parts artwork | The opening sequence, podium and cinematics remain separate. |

The game accepts replacements for race and shared crash frames, terrain, decals, driver portraits, showroom cars, shop parts, the merchant, six menu labels, HUD symbols and mapped race effects. It also checks title, difficulty flow, hero and planet selection, dealership, showroom, garage, options, password and podium scenes where artwork matches. Floating text, fades and higher-priority objects retain their native pixels. The graphics editor labels unmapped sheets and cinematics **Editor preview only**. Some appearances in the game use a different sheet from the one being edited.

Remastered uses the same custom driver artwork in Select Hero, matchups, the moving podium and the Hall of Heroes. Portraits follow the game's brightness during fades. Only visible portrait pixels are replaced, keeping foreground text and standings readable. The car shop and portraits use a separate graphics program, so they work even when a device cannot compile the full track effects. In that case races keep the remastered cars, dashboard and static track artwork.

The built-in 128 × 128 custom portrait appears immediately. An [optional private 384 × 384 illustration](FAMILY-HOSTING.md#optional-6-driver-portraits) supplies full detail at 6× and is resampled directly at smaller sizes. Original mode keeps the game's 64 × 64 portraits.

## Phase 2 · Remastered tracks

The [material table](../web/track-materials.js) assigns every planet tile a surface. Road seams, tire marks, dirt and ice follow the course as the camera moves. Ramps have grip strips, arrows have reflectors and the finish line has a new diamond pattern. On **Medium** or **High** effects, the race frame drives reflections on the chemical pools, water, lava and slippery patches. **Reduced motion** and **Performance** keep those highlights still.

The [hand-drawn accents](../web/landmark-art.js) follow each tile's orientation. They include Chem VI sentries, Drakonis ribs, Bogmire pipes, New Mojave armor, NHO spires and Inferno vents. The graphics editor includes these static accents in the 6× preview, enlarged neighborhood, export and paint canvas. Check the road materials, lighting and motion in a race. A private terrain master takes precedence over the built-in detail for that tile.

The renderer shares one active planet's 6× sheet across cameras and scales from it at 4× and 2×. Each HD camera with replacement vehicles carries four 7 × 7 grids of tile references (392 bytes total) alongside the original road patches. These let the display redraw the road and checkers uncovered by a narrower car. Bridges, pickups and foreground sprites retain their drawing priority. Edited courses and bonus cups inherit their base planet's materials. Separate Chile scenery without tile IDs keeps its own artwork.

## Phase 3 · Race effects and pickups

[Race effects](../web/race-effects.js) draws missiles, plasma, bouncing shots, debris, smoke, explosions and nitro flames from 6× masters. The five [wreck frames](../web/crash-art.js) use broken flame edges and sparks. The original animation selects the pose and timing. Vulcan rounds, dynamite, impact sparks and grappling cables follow the visible weapon pixels, even when a cable tip moves outside the camera. Oil, mines and the three pickups use paired [ground tiles](../web/decal-art.js) with planet-specific highlights.

The Family renderer packs visible effect addresses and flips into unused values of the same 16-bit camera map. Custom weapon details use a reusable local buffer. The laptop renderer retains its separate effect map and honors private replacement sheets. The graphics editor shows built-in detail for the projectile and explosion sheets when no replacement is installed.

## Phase 5 · Menus, garage and dashboard

The menu keeps its existing controls, entry order and layouts. The [lettering](../web/menu-art.js) follows the visible text, including driver names, bonuses, paint choices, prices, passwords and purchase warnings. Unknown glyphs and fading panels retain their source pixels. The [garage and shops](../web/garage-art.js) share a brushed metal finish, vehicle displays and 27 equipment and upgrade images. The delivery crane, paint marker, action borders and level indicators follow the game. Options and password screens use the same vehicle models as the dealer. Phase 4 portrait artwork is unchanged.

The [dashboard](../web/hd-hud.js) keeps the equipment symbols and live map visible. It adds placement while racing, armor hearts, ammo brackets, countdown lights, pickup notices and race warnings. Each camera follows its own driver. The native picture determines which signals are visible after a pause or rollback.

## Phase 6 · Lighting, shadows and scenery

On the Family website, open **Settings**, choose **Remastered** graphics and set **Performance** to **Quality** to see all four effects levels. Each browser remembers its own preferences. On a landscape phone, Settings is also available through the Network or Performance panel.

| Effects | Race picture |
| --- | --- |
| Off | Keeps the HD artwork without extra lighting. |
| Low | Adds the planet tint and one soft shadow per visible car. |
| Medium | Projects both axles, turns headlights with the car and lights the terrain around visible weapons. Adds moving scenery, brake lights, boost glow, smoke, dust and sparks. |
| High | Extends the headlight beams, lights rapid-fire rounds and increases scenery and particle detail. |

Automatic on phones and Speed cap Family races at 2× and Low. Battery saver turns off extra effects. These limits preserve the saved choice so it returns when the limit is removed. Menu and portrait resolution stay independent of race effects.

[Shadows](../web/race-light.js) use height above the road. They stay under the tires on ramps and bridges, spread during a jump and disappear over a hole. A fully obscured car or projectile casts no light. The dashboard, foreground sprites and car paint remain clear of weapon glow.

The [scenery shader](../web/track-materials.js) animates amber vapor on Chem VI, violet rock faces on Drakonis, water reflections on Bogmire, sand on New Mojave, ice on NHO and cooling lava on Inferno. These effects stay on scenery tiles and follow world coordinates and race time. Pausing freezes them and replaying a frame restores the same pattern.

## Local storage and checks

The host stores immutable PNGs, the manifest and previous versions in `.local/graphics/`. Back up the whole directory. Superseded files may remain on disk. Only active hashes are available through the host's origin-checked local POST requests. Private packs stay out of Git and the guest page. Artwork has its own manifest and does not change the gameplay save key. Gameplay and original asset packs still have their own save slots.

The WebAssembly renderer prepares terrain and vehicle poses from live video memory once per displayed race frame. Each selected camera gets its own pixels, dashboard and pickup feedback. For remastered graphics, the renderer also supplies tile and sprite ownership maps, a list of visible tiles and lighting commands. Local replacement packs can use a separate map of effect addresses. The [JavaScript reference](../scripts/race-views-reference.mjs) is used only for offline asset tools and regression tests. Assets decode on demand. Missing graphics fall back to the game. The local and online compositors use separate output buffers. The stream omits the host's CRT setting.

Phase 6C sends the race pixels directly to WebGL. The presenter keeps the latest frame available for Original mode, comparison, pause, raw streams and recovery from context loss. Menus still use the 2D canvas so browser text and standings appear in the filtered picture.

WebAssembly supplies a tint, accessibility flags and up to 112 lighting commands per camera. Each command contains six floats. The presenter uses the camera's existing visibility maps and a scratch buffer of up to 152 commands for the projected lights and shadows. WebGL draws the shadows, glows and particles in order into a reusable texture with one instanced draw. It reuses the result on an unchanged frame. If the lighting program or render target fails, Canvas 2D supplies that layer and the HD compositor keeps running. Both paths composite premultiplied colors. Minor differences in antialiasing are expected around shadow edges.

Run these checks from the repository root with the private build and extracted library present. Browser checks need Playwright and its browser binaries as described in [online testing](NETPLAY.md#repeatable-checks).

```powershell
python -B -m unittest discover -s scripts/assetlib -t scripts
python -B scripts/assets.py verify
npm.cmd --prefix server test
node scripts/graphics-replay-test.mjs
node --test scripts/track-materials.test.mjs
node scripts/terrain-remaster.mjs --screenshots
node scripts/terrain-remaster.mjs --webkit
node --test scripts/race-effects.test.mjs scripts/dashboard.test.mjs server/hd-hud.test.mjs
node scripts/effects-remaster.mjs --screenshots
node scripts/effects-remaster.mjs --webkit
node scripts/menu-remaster.mjs --screenshots
node scripts/menu-remaster.mjs --webkit
node scripts/garage-remaster.mjs --screenshots
node scripts/garage-remaster.mjs --webkit
python scripts/web.py family
node scripts/phase3-parity.mjs --tracks --timing
node server/check-display.mjs
node server/check-lighting.mjs
node scripts/light-remaster.mjs --screenshots
node scripts/light-remaster.mjs --webkit
node scripts/rocket-tilt.mjs
node --test scripts/race-transfer.test.mjs
node server/check-graphics.mjs
node server/check-remaster.mjs
node server/check-portrait-quality.mjs
node server/check-portrait-quality.mjs --webkit
node --test scripts/portrait-scenes.test.mjs
node server/check-setup.mjs
node server/check-stream.mjs
node server/check-multiplayer.mjs
node server/check-mobile.mjs
node server/check-mobile.mjs --iphone
```

The terrain check compares the material layer off and on with identical cars, static artwork and lighting. It covers the starting grid and a moving view on all 36 originals, track 37, eight custom rounds and a mid-ramp view. It checks priority, camera alignment, motion settings, replay stability and game state hashes. It also simulates a phone rejecting the track shader and compares the fallback pixel by pixel with the same race with materials disabled. The optional screenshots stay in `.cache/terrain-remaster/`.

To check local split-screen speed, run `node server/check-remaster.mjs --timing` with Chrome installed and hardware acceleration available. After a warm-up, it drives three cars and then four for ten seconds each with Remastered widescreen graphics. It checks that every camera moves and counts game updates, first-camera GPU submissions and generated audio samples separately. It also verifies that GPU lighting runs without continually repainting the hidden first-camera canvas. GPU submissions do not measure monitor refresh or network delivery. The Phase 3 timing test above isolates the cost of preparing cameras, excluding simulation, audio, message delivery and GPU presentation. Run it without competing builds or benchmarks. The game targets about 60 updates and 32,040 stereo sample frames per second.

The local checks use temporary ports, simulated controllers and disposable saves or packs. Desktop WebKit with an iPhone preset covers layout and input. Its silent fallback does not verify sound on a physical iPhone. A real phone, real controller and a remote connection are still needed for device latency and audio checks.
