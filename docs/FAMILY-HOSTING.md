# Family rollback hosting

The family site runs a copy of the simulation on each participating device. An approved browser can create a room and invite people for one or more seats. Once the service is deployed, any approved player can host while the original laptop is off. The browser that created that particular room still needs to stay connected. The [existing local and streamed game](NETPLAY.md) remains separate.

## Try it on this computer

Run these commands from the repository root with Node 22 or later and the [browser build prerequisites](../README.md#browser-build-tools).

```powershell
npm ci --prefix server --ignore-scripts
python scripts/family-release.py
node server/family/server.mjs --open
```

The server binds only to `127.0.0.1:8096`. On Windows, **Play family.cmd** or `--open` opens the browser with the one-time administrator link, or reopens an existing server. For manual setup, retrieve the pending link privately in a second terminal with `node server/family/server.mjs --link`. It expires on first use or a server restart. Subsequent visits use [the ordinary local address](http://127.0.0.1:8096/) in the same browser profile.

The local site now uses the same verified primary and recovery engines as hosting. **Play family.cmd** runs the preparation step automatically. On a fresh install use a full Git checkout containing `fb0c57e`, `fae9b17`, `7055804` and `2d4bc06`. Preparation reads those historical sources into `.cache/family-release/`, builds the missing versions and checks the loaders and Wasm against the release hashes. It leaves the active checkout and game library alone. Reusing a prepared release skips compilation. Stop an older Family server with Ctrl+C between races before reopening the launcher.

Use separate **browser profiles** for a local test of multiple computers. A second tab in the same profile takes over its device connection. Each device imports its own verified game data and remembers it locally where browser storage permits. The local server never publishes an invitation outside this computer. Close the process with Ctrl+C to end its rooms. A different port or domain creates a different browser storage origin.

The local approval list lives in `.local/family-state/devices.json`. The pending local link is stored in `.local/family-state/bootstrap.url.txt` until registration. Both files are excluded from Git. To recover after losing the registered administrator's browser profile, stop the local service, move the approval file to a private backup outside the working tree, then restart and approve each trusted device again. Browser career saves stay separate. Export a backup before clearing site data or changing devices.

The existing local settings, team, portraits and optional automatic game import still use `.local/family/`. Only the engine files come from `.local/native-only/`. A reload on the same port and browser profile keeps the old approvals and browser saves. Opening an older career can download a recovery engine once during that visit.

New careers use the current engine. In an older race, the host and guests use the same historical engine selected from the career. A 12B–13 journal keeps its original native intro on the compatibility engine. Phase 14 journals retain the exact build that ran the race. A pre-12B journal keeps its legacy intro, even after being exported again from a newer site. The first resume can take longer because each device checks that engine's speed and verifies the replay before starting.

## Edit a new online career

On an approved device, wait for the game to load and open **Rules** in the game menu before creating a room. On phones, leave fullscreen to see the toolbar. Choose **Presets → Family** for the shared settings. The initial setup gives each driver $50,000 and pays every place. Choose **Use these rules** to restart at the title screen, then start a new game. Guests review the host's rules before joining. Existing careers resume with their saved rules.

- **Race** selects Career, Points Cup or Win Chase. Choose the [game mode, car assignments and driver abilities](MOTORSPORT.md) before creating a room.
- **Vehicles** sets [equipment by button](MOTORSPORT.md#phase-21--flexible-equipment), charge limits, armor and colors for the five dealer cars. Family gives the Dirt Devil missiles, Nitro and Jump Jets and all five cars nine paint choices. Saving Family settings shares the model setup. Existing careers and named presets keep their own rules.
- **Fleet** builds up to eight designs. Select a vehicle for each human seat. The invitation includes the assignments. Use **Dealer car** to follow the settings under Vehicles.
- **Race** also controls game speed, circuit and laps. Enter `1=3, 8=4` for three laps on track 1 and four on track 8. Use track IDs 1–37 and 1–9 laps. The track editor has its own lap count per round.
- **Economy**, **Vehicles** and **Upgrades** control budgets, rewards, dealer prices, performance, parts and equipment. **Drivers** covers [the 15 built-in drivers and their bonuses](GAMEPLAY.md#choose-a-hero). Use [**Add driver**](ASSETS.md#create-a-driver) to add up to eight people. Save a named preset before switching to **Original**.
- A custom roster belongs to the career. Names appear in the preview. Converted portraits and optional short name clips travel through the room coordinator to participants after they join. The rules fingerprint covers these bytes. The coordinator keeps the roster in memory for the room. Saved presets, exported JSON and career backups include the converted media. Treat those files as private. Use **Careers** to resume a custom driver on the family site. The original game passwords cannot encode the new slots.
- **Difficulty → Computer drivers** defaults to **Match game difficulty**. Family, saved presets and imports keep this choice. A manual override affects only opponents. The in-game difficulty still controls career progression. If the last applied settings exactly match the old Family night preset with Rookie opponents, new games now follow the in-game selection. Other custom settings are preserved.
- **Presets** can save up to 100 named combinations on this browser. Export a JSON file to move one to another device. The local browser and family site editors exchange full presets. The separate desktop asset explorer reads the gameplay and driver fields. Importing an explorer preset keeps the current race options.
- **Discard** restores the last applied values. **Presets → Original → Use these rules** resets all settings for new games. Saving or deleting a named preset leaves the running game untouched.

### Shared Family settings

Approved hosts can share the driver roster and gameplay balance through **Rules → Presets → Save Family settings**. The editor asks for confirmation. The server checks the revision to prevent one editor from overwriting another host’s changes. On a conflict, save a named copy before choosing **Reload Family**. Guests receive the rules of their room when joining. Only approved hosts can read or change the shared preset online.

A fresh browser starts with **Original**. Choose **Family → Use these rules** once on each device to follow updates, including on devices that used the older preset. The site checks for changes on reload and before creating a new game. Each host keeps the current mode, course, custom series, laps, speed, fleet and computer difficulty. Existing careers and rooms keep their rules. Choose **Original → Use these rules** to reset.

Cloudflare stores the shared preset under `presets/family-shared-v1.json` in the Family Durable Object. Deploying a new build preserves it. The laptop game and its local lobby use a separate copy at `.local/family/presets/family-shared-v1.json`. Before the first save, the server can load a seed roster from an exported gameplay preset with custom drivers at `presets/family-team-v1.json` in the private bucket or under `.local/family/` locally. Saving rules leaves the seed untouched. After a private voice update, new games refresh matching original clips by name and recording fingerprint. Separate recordings and other driver edits stay in place. With no seed or saved preset, Family keeps the current drivers. Keep presets, photos and recordings out of public staging and Git. The size limit is 192 KiB.

#### Optional 6× driver portraits

For each driver in the private seed roster, put the original square illustration in `.local/family-drivers/portraits/<lowercase driver name>.png`. Use the same crop as the preset, at least 384 pixels on each side. With Chrome and Playwright installed, run `node scripts/portrait-masters.mjs`. To add just one portrait, run `node scripts/portrait-masters.mjs --driver "NAME"`. The tool uses the editor importer at its default crop and verifies both saved portrait fields for each selected driver before writing any textures. If a check fails, review the source file and crop.

The local game and Family server read the resulting 384 × 384 PNGs from `.local/family/portraits/`. For a hosted release, upload just those PNGs to the private `FAMILY_BUILD` bucket under `portraits/`, preserving their filenames. Each key is the SHA-256 of the decoded portrait bytes followed by the decoded HD bytes. Renaming or reordering drivers keeps the same key. Each file must fit within 512 KiB. Keep both the source illustrations and the generated images out of Git and public staging.

The browser requests matching portraits when it launches a roster. The hosted route requires an approved device or a claimed session. Missing files leave the driver's existing 2× artwork in use. Saves, invitations and gameplay checksums are unchanged.

## Trust and privacy

- Invite only people you trust. A single-use game link grants its bearer the specified seats for one room. An administrator's device link grants ongoing permission to host. Both expire unused after 15 minutes. A guest can preview the invitation before claiming it. Reissuing an overlapping invitation invalidates the previous link. Keep links out of issue reports, logs and screenshots.
- Device identity uses a non-exportable P-256 key in IndexedDB and a one-use server challenge. The service stores approved fingerprints, browser names and roles. The hosted Worker requires an approval or invitation to open a lobby connection. The loopback test also allows pending local browsers to request approval. Verify a new fingerprint privately before approving it. A name is self-reported. Revoking a device removes its approval and closes its current access. A fresh invitation can allow it back.
- The shell and shared scripts are public. Only signed-in approved browsers and active room members can fetch the family engine and the optional private game file. A guest preview alone grants no access. The browser checks the game and saves it in IndexedDB. Revoking a device stops future access through the site. It cannot erase files a participant already received. Careers remain in browser storage and can be backed up manually. Peers exchange controller packets, race settings, checksums and bounded input history for synchronization. Treat participants as able to reconstruct a race from its inputs.
- Signaling sees device IDs, names, rooms, seat assignments, settings and network candidates. By default the browsers test both direct WebRTC and encrypted TURN where available. Testing a direct link may reveal network addresses to other participants even if the relay wins. When both paths work, standby probes and a copy of every sixth steering packet use a small amount of TURN traffic even if direct wins. The relay and service operators can observe connection metadata. No camera, microphone, gameplay video or audio stream is used.
- Keep the room visible and the device awake. A lost connection reserves the seats for 90 seconds. A reconnecting device signs again. The creator can replace a disconnected player. A departure or reassignment can require a new synchronized start. The creator leaving or exceeding the grace period ends the room. WebSocket sessions renew after eight hours. The Durable Object stays active while ordinary sockets are open. Room state and invitations are in memory, so a restart or deployment can end play. Only approved devices survive a service restart.

## Check the implementation locally

Run `python scripts/family-release.py` first. Local Worker tests, the normal launcher and deployment preflight all use the same verified engine files. To test backup copies with a separate browser origin, use **Play Family preview.cmd** or `node server/family/server.mjs --native-only --migration --open` on port 8098. The standalone compatibility diagnostic `node server/family/server.mjs --compat-only --open` uses port 8099 and supports only older saves. The experimental `--native-only` mode uses port 8097. These modes have independent device registries and leave normal settings alone.

```powershell
node --test server/family-security.test.mjs server/family-settings-sync.test.mjs server/local-family-settings.test.mjs
node server/family/check-mesh.mjs
node server/family/check-mesh.mjs --worker
node server/cloudflare/family-check.mjs
node server/cloudflare/family-stage.mjs
node server/cloudflare/family-preflight.mjs
node server/cloudflare/family-engine-check.mjs
node server/cloudflare/family-shell.mjs
npx wrangler@4 deploy --dry-run --config server/cloudflare/family.toml
```

The security suite uses the server's `ws` dependency. The browser and Worker checks also require optional Playwright and Miniflare packages discoverable through Node or `NODE_PATH`. Use `$env:CHROME_CHANNEL='chrome'` with installed Chrome, or install Playwright's matching Chromium. The Worker test uses Miniflare 5 with a matching workerd binary. These tests use disposable profiles and an isolated bucket. The mesh test checks four browser contexts, six direct peer links, reliable and unordered packets, a link interruption, a bulk transfer and reconnection. The Worker test runs the same invitation and access tests against local Durable Object and R2 bindings. The shell check exercises actual device approval, private engine startup and reloading the approved site with a cartridge-free build. No game file is needed for these checks.

Staging copies only the files in `server/family/assets.mjs` into `.local/family-public`. Review the list and the resulting directory before deployment. The only permitted build files in this public directory are license notices. Never publish the checkout, the entire `web` tree, the desktop or embedded browser engine, `.local/build`, a cartridge, asset catalog, title snapshot, input history, backup or private key. Use the dedicated `family.toml` configuration throughout. The old `wrangler.toml` targets a different protocol.

### Optional local relay tests

The isolated relay fixture requires `node-turn@0.0.6`. Keep this dependency in the local test directory. The fixture binds to loopback, creates random credentials and runs in a separate test worker. It signs ChannelBind responses and supplies client ChannelData forwarding for local allocations. The final check uses the local game file and adds a rule change, export, import and a second approved host.

```powershell
npm install --prefix .cache/family-lab --no-save --no-package-lock --ignore-scripts node-turn@0.0.6
$env:NODE_PATH += ";$(Get-Location)/.cache/family-lab/node_modules"
node server/family/check-mesh.mjs --worker --relay
node server/family/check-mesh.mjs --worker --legacy
node server/family/check-mesh.mjs --worker --compare
node server/family/check-mesh.mjs --worker --compare --relay
node server/family/check-mesh.mjs --worker --compare --relay --blocked-direct
node server/check-family.mjs --race --worker --compare --relay --edited
node server/check-family.mjs --race --worker --compare --relay --auto-game --cold --backup
node server/check-family.mjs --race --worker --compare --relay --auto-game --creator --backup
node server/check-family.mjs --race --worker --relay --edited --backup
```

The four-browser comparison uses controlled delays on the probe traffic to check that each pair agrees on the active path, keeps only measured connections open and retests a broken link independently. With `--compare` alone, one browser lacks TURN credentials. With `--blocked-direct`, one browser loses all direct probes. With `--legacy`, one browser omits the comparison capability at login.

After staging, test the online editor with the local family engine and game copy. These commands use disposable profiles and a local Worker.

```powershell
node server/cloudflare/family-editor-check.mjs
node server/check-family.mjs --worker --race --edited --backup
node server/check-family.mjs --race --backup --migration
node server/check-family.mjs --worker --race --backup --migration=flow
node server/check-family.mjs --worker --race --backup --migration=first
node server/check-family.mjs --worker --race --backup --migration=previous
node server/check-family.mjs --worker --race --backup --migration=skid
node --test scripts/rollback-checkpoint.test.mjs
```

## Optional Cloudflare deployment

These steps provision external services and can incur charges. Use an authorized account and a new, dedicated HTTPS subdomain in an active Cloudflare zone. The checked-in configuration has no public route, disables the workers.dev address and preview URLs, and uses the private bucket `rnr-family-private-build`. Choose another name in both the configuration and commands if that name already belongs to another project.

1. Complete the local checks above. The release check compares all public files with the source, verifies each loader and rollback interface, and checks every engine and its initialized memory for private game data. Verify the intended Cloudflare account. Create a private bucket for a new site only. Keep public bucket access, development URLs and bucket custom domains disabled. See [Wrangler R2 commands](https://developers.cloudflare.com/workers/wrangler/commands/r2/).

   ```powershell
   npx wrangler@4 login
   npx wrangler@4 whoami
   npx wrangler@4 r2 bucket create rnr-family-private-build
   $pins = node --input-type=module -e "import {nativeBuild,flowBuild,firstBuild,previousBuild,awardsBuild,skidBuild} from './web/family/engine-pins.js'; console.log(JSON.stringify({preview:nativeBuild,compat:flowBuild,first:firstBuild,previous:previousBuild,awards:awardsBuild,skid:skidBuild}))" | ConvertFrom-Json
   foreach ($folder in 'preview','compat','first','previous','awards','skid') {
     $id = $pins.$folder
     foreach ($file in 'rnr.js','rnr.wasm') {
       $key = "rnr-family-private-build/engines/$id/$file"
       $source = ".local/native-only/$folder/$file"
       npx wrangler@4 r2 object put $key --file $source --remote
       if ($LASTEXITCODE) { throw "Upload failed for $key" }
       $copy = ".local/native-only/$folder/verified-$file"
       npx wrangler@4 r2 object get $key --file $copy --remote
       if ($LASTEXITCODE -or (Get-FileHash $copy).Hash -ne (Get-FileHash $source).Hash) { throw "Check failed for $key" }
     }
   }
   node server/cloudflare/family-preflight.mjs
   npx wrangler@4 deploy --config server/cloudflare/family.toml
   ```

2. Replace the example hostname below with your own. The bootstrap command prints the hash to enter at the Worker secret prompt and a private, single-use link to open later. Keep the link private. Once an administrator exists, the service refuses additional bootstrap links even if the secret changes.

   ```powershell
   node server/family/bootstrap.mjs https://race.example.org
   npx wrangler@4 secret put FAMILY_ADMIN_HASH --config server/cloudflare/family.toml
   ```

3. For restrictive networks, create a [Cloudflare Realtime TURN key](https://developers.cloudflare.com/realtime/turn/generate-credentials/). API creation uses account-level **Realtime Admin**. Enter only the dedicated TURN key ID and its corresponding key secret at the Worker prompts. Keep the Cloudflare account token out of these settings. The server requests hour-long credentials for authenticated room participants. It refreshes cached credentials on the next connection after 45 minutes. STUN discovery is configured by default on the Worker. Without working TURN credentials some pairs may be unable to connect. The local Node test defaults to no external ICE services.

   ```powershell
   npx wrangler@4 secret put FAMILY_TURN_KEY_ID --config server/cloudflare/family.toml
   npx wrangler@4 secret put FAMILY_TURN_API_TOKEN --config server/cloudflare/family.toml
   ```

   A separately managed coturn server can use `FAMILY_TURN_SECRET` and comma-separated `FAMILY_TURN_URLS` instead. Set discovery endpoints with `FAMILY_STUN_URLS`. Keep all credentials server-side. Secret changes can immediately deploy a Worker version. Schedule changes between races.

4. Choose one approved address. For a dedicated workers.dev test address on an account with an existing Workers subdomain, copy `family.toml` to the ignored `family-site.toml` and change `workers_dev` to `true`. Keep previews disabled and leave out the routes block. For a [Worker Custom Domain](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/), keep `workers_dev` disabled. This second option changes DNS and certificate provisioning. In the private copy, put the following at the top level before the first section and use that copy for subsequent deployments. Preserve the other settings.

   ```toml
   routes = [{ pattern = "race.example.org", custom_domain = true }]
   ```

   ```powershell
   npx wrangler@4 deploy --config server/cloudflare/family-site.toml
   ```

5. Run `node server/cloudflare/family-live-check.mjs https://race.example.org` with your actual origin. Add `--auto-game` if private game setup is enabled. This compares the public site against staging and confirms that signed-out visitors cannot access any engine, private storage or lobby resources. Open the private administrator link once on your own device. Confirm a second profile cannot reuse it. Approve a trusted sibling through a single-use device link and confirm that they can host with the first browser closed.

### Updating a private engine

The hosted site uses a private primary engine and five historical releases. Update the primary loader and engine digests in [engine-pins.js](../web/family/engine-pins.js), preserving the previous primary in the ordered career release history. Keep the recovery pairs fixed for old careers. Verify historical replay, the new size and exports, and the matching configuration in the deployment template and your private site file. The Worker enables the recovery routes only for the pinned primary build.

For an existing site, record the current Worker version and keep its assets. Run `node server/cloudflare/family-stage.mjs` followed by `node server/cloudflare/family-preflight.mjs`. Check all twelve private files against preflight. Use the upload loop above with just the missing release folders. Set `FAMILY_ENGINE_SHA256` in the private site's `[vars]` to the primary Wasm hash. Deploy with the existing site configuration, then run the live check. Leave previous objects intact for rollback. Deploy between races because active invitations and rooms may close when the Worker restarts.

### Optional automatic first load

The hosted Family site downloads a private asset library once per approved browser. Guests must join a race first. The WebAssembly engine uses the library for graphics, audio, tracks and gameplay tables. Existing browsers reuse their verified library or convert an older cached cartridge locally.

1. Check `.local/build/game.rnrlib` against `LIBRARY_SIZE` and `LIBRARY_SHA256` in `web/library.js`. Put it at `game/usa-v1.rnrlib` inside the private `FAMILY_BUILD` bucket and verify the readback before deploying. Keep the library out of the public shell. The loopback server uses the same key under `.local/family/`.
2. Set `FAMILY_AUTO_GAME = "library"` under `[vars]` in the ignored `family-site.toml`. Replace any legacy `"1"` setting. Both an unset value and the old setting now leave setup manual. The server has no cartridge download route or fallback. Manual file selection can still convert a compatible cartridge on the device.
3. After staging, run `node server/check-family.mjs --worker --library --creator --race --cold` on a disposable local Worker. This checks the guest join gate, one initial download per browser, cached reloads and career recovery after **Clear downloaded game assets** followed by **Load game**.
4. After deployment, run the live check with `--auto-game`. Anonymous requests for `/family/game` must return 403. Both direct storage paths must return 404. The browser checks the downloaded length and SHA-256 before saving.

## Real network verification and recovery

Start with the [field test guide](NETWORK18.md) for controlled direct and TURN rooms, local report comparison and repeatable loopback tests. [Connection recovery](HANDOFF18.md) explains when the race resumes automatically and when the creator must confirm.

The normal address enables automatic selection. For each pair, the browsers open independent direct and TURN-only WebRTC connections in parallel when both are available. Each end times 12 round trips per path on the unordered controller channel, spaced 55 ms apart. A reply taking over 800 ms counts as lost. Once a path has usable results from both ends, the offerer waits up to 1.8 seconds for the other path. A peer with no TURN credentials can proceed directly. Older tabs use the original single WebRTC connection until refreshed.

For each metric the worse of the two ends counts. The score averages the median and 90th percentile in milliseconds and adds 3 ms per percentage point of loss, plus 800 ms if fewer than half the probes returned. Direct wins close results within 6 ms or 4% of the better score, whichever is larger. If only one route succeeds, the pair uses it. The peers confirm the choice on the reliable channel. If both browsers support [in-race switching](HANDOFF18.md) and measured both paths successfully, the other connection stays available as a backup. A reconnect runs a new comparison for that pair.

To check the real relay with an isolated Worker, pipe a JSON object containing only `FAMILY_TURN_KEY_ID` and `FAMILY_TURN_API_TOKEN` from a trusted secret store to `node server/family/check-mesh.mjs --worker --cloudflare-turn`. Never paste keys into a command line. This test sends synthetic data through the paid service and checks six relay links, both data channels and reconnection. It uses disposable local profiles and no production invitations or game files.

For a driving test, use the same private input with `node server/check-family.mjs --worker --race --cloudflare-turn`. This requires the local game copy and staged release. The test opens the creator page in relay-only mode, follows a new invitation in a second profile, checks the route in **Network**, and tests reconnect and career recovery.

Add `--compare` to either Cloudflare test to check automatic selection with real measurements. For a manual relay-only test, open the creator page with `?relay=1` and send fresh race invitations. They inherit that setting. A relay-only browser requires TURN on each of its links. Check **Network** on each device during the race. Test on both home networks and a cellular connection, then change Wi-Fi networks mid-race. Compare the slowest player's input response, stalls, correction depth and audio across repeated races. Use the players’ actual networks to measure long-distance performance.

Use [Wrangler rollback](https://developers.cloudflare.com/workers/wrangler/commands/workers/) to restore the previous Worker and shell. The previous version still references its own private objects. Restore its corresponding local configuration before any subsequent deploy. Worker rollback leaves device approvals and stored objects intact. **Keep pre-upgrade career backups.** Earlier builds cannot open a career stamped with a newer game version. Reopen those careers once the corresponding release is restored.

```powershell
npx wrangler@4 deployments list --config server/cloudflare/family-site.toml
npx wrangler@4 rollback PREVIOUS_VERSION_ID --config server/cloudflare/family-site.toml
```

To shut down public access, remove the dedicated Worker domain and confirm no route, workers.dev endpoint, preview or public R2 URL remains. Revoke the TURN key if it is no longer needed. Removing the site changes access to local browser data, so export career backups first. For an urgent credential incident, isolate the route immediately and review device approvals before reopening it.

## Private soundtrack storage

The Family coordinator keeps the song catalog under the Durable Object storage key `music`. Audio lives in the existing private FAMILY_BUILD bucket under `music/<uuid>.mp3`, separate from versioned engines. Keep public bucket access disabled. Deployments leave both the catalog and uploads in place. The laptop server uses its private state directory under `music/`.

Only the admin can edit. Approved devices and guests who have joined a room can read enabled songs through `/family/music`. A preview link alone grants no access. A room transmits the selected ID over its reliable channel. Clients stream uploads from the authenticated service and render SNES tracks locally from the verified library. No song bytes enter the public shell, room messages or portable careers.

After staging, run `node server/cloudflare/family-music-check.mjs <disposable.mp3> --grid` with the same Playwright and Miniflare dependencies used by the shell check. It uses disposable local storage and a local game library. Keep test audio out of the repository.
