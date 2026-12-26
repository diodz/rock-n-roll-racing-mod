# Vehicles, drivers and game modes

These additions share the [course and planet system from 5A–5C](COURSES.md). Both the local browser and the family site use the same gameplay editor. The Windows launcher and the desktop asset explorer have separate menus.

## Try a three-race tour

1. Save any race you want to keep. On the laptop open [Garage → Gameplay editor](http://127.0.0.1:8080/?editor=rules). On the family site the creator opens **Rules** before making a room.
2. Choose **Race → Track editor → Load cup → Frontier Cup · example → Use championship**. You can draw your own tracks here too. Select **Game mode → Points Cup** and check **Number of races** is 3. For a one-race test, choose **Switchback 37** from **Circuit**, set **Track laps** to `37=1` and set **Number of races** to 1.
3. In **Fleet**, add Kestrel, Atlas, Firefly or Pocket Rocket. Assign designs to the seats people will use. Leave a seat on **Dealer car** to race the chassis you buy.
4. In **Drivers**, choose or add drivers. Save the complete selection with **Presets → New preset**. Choose **Use these rules** to restart. On the family site, create the room and send invitations as usual. Everyone sees the same race format and vehicle assignments.
5. Choose the player count and difficulty, select heroes, buy a chassis and start racing. The normal parts shop works between rounds. The final results stay on screen. Use **Garage → Restart** locally or start another career on the family site.

Use **Presets → Original → Use these rules** to return to the unmodified settings. To move a complete preset between browsers, choose **Export** under **Presets**, then **Import** on the other device. A cup export in the track editor carries only its schedule and tracks. Presets can include portraits and name recordings, so share them privately.

## Weapon damage

Open **Gameplay editor → Weapons**. Use **−** or **+** or type a value from **0 to 12 HP** in steps of **0.5 HP**. Choose **Use these rules** to play. To share the values as the Family defaults, choose **Presets → Save Family settings**. **Reset** on the Weapons tab restores just the damage values.

| Weapon | Default damage | Applies to |
| --- | ---: | --- |
| Dynamite | 4 HP | Each car caught in the blast |
| Rogue Missile | 3 HP | Each missile hit |
| Bear Claw Mine | 2 HP | Each dropped mine |
| VK Plasma Rifle | 2 HP | Each shot |
| Sundog Beam | 1 HP | Each hit |
| K.OS Scatterpack | 1 HP | Each projectile |
| Vulcan Minigun | 0.5 HP | Each bullet |
| Inferno Flamethrower | 0.5 HP | Every 0.2 seconds of flame or burning oil contact |
| BF’s Slipsauce | 0 HP | Each car once per dropped slick |

The same values apply to all cars, including computer drivers. Half points carry over across weapons. The dashboard rounds remaining HP up, so two 0.5 HP hits take one point off the gauge. At 0 HP, weapons still cause their usual skids and knockback. Unlit track hazards keep their original effects.

Invited players can review changes before joining. Older Family careers with Dynamite keep the original 3 HP blast so their race replays stay in sync.

## Wheeled car upgrades

Choose **Gameplay editor → Race → Wheeled car upgrades**. One switch controls advanced parts, power slides and Jump Jet landings for human drivers in a Dirt Devil, Marauder, Air Blade or Pocket Rocket. Family enables it by default. Original keeps it off. Use **Presets → Save Family settings** to share a change. Existing careers keep their rules.

**Power slide.** At speed, stay on the gas, hold **Down** and steer through the bend. With auto gas, just hold Down and steer. On touch screens you can steer with **LB** or **RB** while holding Down. Release Down while still accelerating to get a short boost. Charge for at least 0.15 seconds, or 0.30 seconds for the longer boost. A crash, spin or change of turn direction interrupts the slide. The boost uses no Nitro.

**Jump Jets.** Steer in flight to line up your landing. Higher suspension levels give you more airtime. A clean landing at speed carries momentum into a short boost. Ordinary ramps and the separate **Race → Shortcuts** checkpoint limit keep their usual behavior.

**Advanced parts.** Max out the normal engine or tires, then use that same socket in the parts shop. Buy each part in order. Each row adds to the last, up to the speed cap of 48. Trading in the car clears its upgrades. Browser careers remember advanced parts. The original password format only holds the three standard levels.

| Available from | Engine | Tires |
| --- | --- | --- |
| Bogmire | Racing Engine, $75,000 (+2 speed, +12 acceleration) | Racing Tires, $50,000 (+7 grip, +1 cornering) |
| New Mojave | Supercharger, $100,000 (+1 speed, +12 acceleration) | Competition Tires, $75,000 (+7 grip, +1 cornering) |

## Comeback Spin

Start a new game with **three or four human drivers**. One player gets a spin per world. After awards, the game checks whether the last human trails the first human by **800 points or more**. If nobody has spun by the time the group leaves the world, the last human spins after launch. Changing places, repeating the world or choosing early travel cannot give the group a second spin there.

Career uses the current world's points to decide who spins. A tie goes to the better finisher in the latest race. Points Cup and Win Chase use the tour standings and stop awarding spins when the championship ends. Computer drivers never spin or lose money.

Only the driver shown in the center can press **B** to spin. After five seconds the wheel starts automatically. Everyone sees the same result. Press **B** again to continue or let the prize screen close on its own.

With Larry enabled, the wheel opens with “Comeback spin for” and the driver's recorded name. If a name is missing, you hear “Comeback spin!” instead. The original “Whoa!” plays when the prize lands. Careers saved before the full call keep their original announcement timing.

| Prize | Effect |
| --- | --- |
| $75K | Collect $75,000. |
| Player cash | Take the entire wallet of the human championship leader, including their latest race payout. Career uses cumulative points across worlds for this prize. |
| Max kit | Fill equipped guns and Jump Jets to the car's upgrade limits. |
| 3 Nitro | Replace the Grappling Hook or oil with three Nitro charges on the same button. The swap lasts until the driver buys another car. The hook takes priority if both qualify. |
| Armor | Raise armor to its highest level. |

The wheel shows three to five equally sized sectors. It skips upgrades that cannot help, empty wallets and self-steals. Nitro requires room for three charges and a car without Nitro. If fewer than three prizes qualify, the wheel adds $50,000 and, if needed, $35,000. Family careers saved before this feature keep their original race sequence.

## Inferno Flamethrower

Choose **Rules → Vehicles** or **Fleet**, assign **Inferno Flamethrower** to **X**, **B** or **Y**, then choose **Use these rules**. Hold that button to spray in the direction the car faces. Release it to save fuel. The gauge rounds remaining seconds up. One charge buys one second at the Sundog Beam price.

- Sweep the cone across several cars while turning. Walls block the stream. Jump Jets stop the spray and can clear fire on the ground.
- Direct hits and burning oil share a damage interval so overlapping flames cannot multiply the rate. After leaving the fire, a car takes another half point after one second and again after two. Repairs extinguish it. At zero Inferno damage, the stream can ignite oil and dynamite without hurting cars directly.
- Track oil and dropped Slipsauce burn until the race ends. Fire replaces the skid, even for the driver who lit the slick. The first driver to ignite it earns any resulting attack bonuses against rivals.
- Spraying a live stick or dropping one into burning oil detonates it immediately. The driver who planted it keeps the blast credit. The explosion can hurt either driver.

Run `node scripts/inferno-check.mjs` for the Family engine and add `--local` for the laptop build. Both tests cover a four-player grid, fuel use, sound, rendering and rollback before and after ignition.

## Grappling Hook

Open **Rules → Vehicles**, choose a car and set **X**, **B** or **Y** to **Grappling Hook**. For a custom car, use **Fleet** instead. Choose **Use these rules** before starting a race. The default cars keep their usual equipment.

Line up behind a rival on a straight and tap the assigned button once. On the P1 keyboard, **A**, **F** and **S** correspond to **X**, **B** and **Y**. The hook travels straight ahead and can reach beyond the screen. The first eligible car it catches gets pulled backward while your car surges forward. You can lift off the gas or hit a bump without losing the hook. When the cars collide, the cable releases in a shower of sparks and each car keeps half its incoming velocity.

**Cut a corner** by aiming straight across the inside of a bend. Cars pulled into a wall slide along it, lose speed and throw sparks. If the cars get stuck against the wall, the cable turns amber, then red, and snaps after 0.8 seconds. Sliding toward the other car relieves the strain.

**Fire Jump Jets after the hook catches** to clear the inside wall or sail over your rival. The cable releases as you pass, so you keep moving ahead on the way down. Steer into the next turn when you land. Normal landing and **Race → Shortcuts** rules still apply. If you're the car being pulled back, Jump Jets let you escape.

Each shot spends one charge, even if it misses. The shop uses the Rogue Missile price for extra charges. Airborne and invincible targets are safe from new shots. Damage comes from the crash itself. Taking out your target in that collision earns the usual $1,000 attack bonus.

## Dynamite

The **Family** dealer Pocket Rocket comes with **Dynamite** on **B**. Choose **Presets → Family → Use these rules** and leave your Fleet seat on **Dealer car**. You can also put Dynamite on any equipment button under **Vehicles** or **Fleet**.

Tap the assigned button on the ground to drop one bundle behind the car. Holding it spends only one charge. You can drive over the bundle while the fuse burns. The ring marks the blast area and turns red as the warning ticks speed up. After **two seconds** the blast hits every vulnerable grounded car inside the ring at the same elevation, including yours. It deals **4 HP per car** by default and throws surviving cars into a skid. Drive clear or time a jump to be airborne when the fuse runs out.

Each upgrade adds one bundle to your starting and lap refill supply, up to seven. **Upgrades → Equipment → Bear Claw Mine** sets the price for both traps ($20,000 by default). Each has its own supply even if you equip both.

## Phase 22 · Pocket Rocket and Vulcan Minigun

1. Choose **Presets → Family → Use these rules** before starting a new game. Leave your Fleet seat on **Dealer car**.
2. All four cars are visible at the dealer from the first planet. Move right to the **Pocket Rocket** in the last bay. It shares the Marauder's price ($18,000 by default). The hatch uses the same paint shades as its neighbors, with twin stripes across the roof and hood.
3. Tap **X** on Xbox or touch (**A** on P1's keyboard) for one shot. Hold it for six rounds per second at normal speed. Release to stop firing and save ammunition. Tap **B** (**F**) to drop Dynamite and **Y** (**S**) to fire the Jump Jets.

The Pocket Rocket follows the slope of a ramp. In the air its nose lifts on the way up and dips on the way down. Dealer and Fleet versions use the same poses.

**Original** and **Enhanced** use sprites reduced from a 6× render. The parked car still measures 42 × 31 pixels. **Remastered** keeps the finer wheel spokes, grille, stripes and door number throughout the shops and race. Select **6×** and **Quality** for maximum detail, or leave scaling on **Automatic** to adapt to the display and device.

### Remastered cars

The Battle Trak, Havac, Dirt Devil, Marauder and Air Blade now have their own 6× artwork in the dealership, garage, parts shop and races. The Fleet interceptor, truck and buggy use the same rendering technique in races. The Fleet rally hatch shares the Pocket Rocket artwork. Each driver can choose a graphics mode independently of the race rules.

All eight new bodies turn through 32 directions and tilt through nine angles for ramps and jumps. Wheels, treads, lights, fans and spoilers move with the chassis. Changing graphics mode preserves the paint, equipment and handling. A replacement frame in a local graphics pack takes precedence over the corresponding built-in model.

The dashboard shows rounds remaining. A new minigun starts with six rounds. Each upgrade adds six more to your starting supply. A charge pickup adds six rounds during a race, up to 42. **Upgrades → Equipment → VK Plasma Rifle** sets the price per six-round upgrade ($14,000 by default).

**Vehicles → Pocket Rocket** lets you change the equipment, charge limits, armor and available paints. The hatch uses the Marauder's base tuning with 8 more acceleration, 1 more cornering and 2 less top speed. Changing either car's base tuning or price affects both. Dealer armor starts at 5 HP and increases to 6, 8 and 10 HP.

You can put the minigun on another car or button under **Vehicles** or **Fleet**. To tune the hatch independently for a particular seat, use **Fleet → Add Pocket Rocket**. That seat keeps its custom design when it buys a different chassis.

Existing shared Family settings gain the extra choice once. To remove it, choose **Vehicles → Pocket Rocket → Remove Pocket Rocket** and save Family settings. **Original** keeps all five original models and their equipment. A named preset or saved career keeps its own lineup.

## Phase 21 · Flexible equipment

Choose **Presets → Family → Use these rules** before starting a career. Buy the Dirt Devil and keep the seat on **Dealer car** in Fleet. The dashboard shows the three items in the same left, top and right order as the face buttons.

| Xbox or touch | P1 key | SNES | Family Dirt Devil | Original Dirt Devil |
| --- | --- | --- | --- | --- |
| X | A | Y | Rogue Missile | VK Plasma Rifle |
| B | F | A | Lightning Nitro | BF’s Slipsauce |
| Y | S | X | Locust Jump Jets | Locust Jump Jets |

Tap **Y** to launch, then **B** in midair for Nitro. You can also boost first and jump during the burst, or press **B + Y** together. A ramp jump works too. Once airborne, Nitro adds forward speed along the car’s heading and keeps running after touchdown if time remains. Line up before takeoff because steering stays locked in the air.

Each activation of Nitro, Jump Jets or missiles costs one charge. Holding one of those buttons spends no extra charges. Wait for the boost to end before tapping Nitro again. Jump Jets require ground contact. You can still fire missiles during Nitro.

Under **Vehicles**, pick any three different items for a model. Choose an item already on another button to swap the two. The same controls work for a design under **Fleet**. Guns always fire forward and traps always go behind the car. Weapons facing the same direction share a cooldown. Nitro and Jump Jets each have a separate supply, shop price and upgrade level. **Upgrades → Equipment** sets the price per extra charge for each item across all cars.

Pick **Use these rules** to apply your choices locally or to your next room. To share them with other hosts use **Presets → Save Family settings**. Everyone joining a room gets the same setup.

## Phase 20 · Dealer cars

Battle Trak, Havac, Marauder and Air Blade keep their usual equipment in Family. Each model adds **orange, silver, purple and white** to the five standard paints. At the dealer, move down to the color, confirm it, then return to **Buy**. A color another player owns is reserved.

| Setting | Effect |
| --- | --- |
| X, B or Y button | Plasma Rifle, Rogue Missile, Sundog Beam, Vulcan Minigun, Grappling Hook, Inferno Flamethrower, Bear Claw Mine, Slipsauce, Scatterpack, Dynamite, Nitro or Jump Jets |
| Max | One to seven units per slot, including the one supplied with a new car. Oil gives two uses per unit and the minigun gives six rounds. Prices follow the equipped item. |
| Armor HP | Base health plus three upgrade levels, from 1 to 12 HP. Reset the section to follow the shared **Upgrades → Armor** values. |
| Dealer paint | Enable at least five colors per model. The editor preview shows how each paint looks on that car. |

Model settings apply to human and computer cars. To use them, keep **Fleet** on **Dealer car** for that seat. Assigned Fleet designs have their own equipment, armor, paint and performance. **Family** preserves the host's race configuration. **Original** resets race options and restores the plasma Dirt Devil and five dealership colors. Both keep your computer difficulty settings.

The previous shared Family combination of missiles, oil and jets picks up Nitro once. Other custom combinations, existing careers and named presets keep their equipment. To restore oil for future Family races, set **B button** to **BF’s Slipsauce** and save Family settings. Normal saves remember the selected paint. The short legacy password records levels by button and supports the five standard colors. Restore it with the same equipment rules to get the same items.

## 5D · Fleet

Keep up to eight designs in a preset. Each has its own name, body, paint, performance, upgrades and equipment. The starters are an interceptor, a truck, a buggy and a rally hatch. **Rotate** shows another angle. The first free seat receives each new design automatically. Several players can choose the same design. Removing one returns its drivers to dealer cars. Unoccupied seats keep the usual computer vehicles.

| Control | What changes |
| --- | --- |
| **Fleet** | Select a racing design per human seat. This choice follows the seat between races and after reconnecting. |
| **Vehicles** | Tune dealer prices and the standard vehicle models. The purchased chassis still sets the cost, what the dealer offers and which upgrades you own. Changing chassis keeps the assigned design. |
| **Base / Gain / Max** | Base is the level-zero rating. Gain is the total across three upgrade levels, rounded at each level. Max shows the fully upgraded value before driver bonuses. Speed caps at 48 and armor at 12. |
| **Equipment** | Assign three different items to X, B and Y. The matching items appear in the parts shop. Installed levels determine charges. |

Engine levels affect speed and acceleration. Tires affect grip and cornering. Suspension affects jumps. Armor controls health and repair limits. The editor rejects invalid combinations before applying. Body and paint change appearance only. The dealer still displays the purchased chassis. The race renderer draws the custom vehicle in 32 headings, with the game's existing special poses and destruction effects.

## 5E · Drivers

The roster has 15 built-in heroes and room for nine custom drivers. Follow [Create a driver](ASSETS.md#create-a-driver) for portraits, recordings, rival roles and stat bonuses. New drivers appear after Shred. Select Hero and the editor display the [same bonus units](GAMEPLAY.md#choose-a-hero). Choose one additional ability per custom driver.

| Ability | Extra pickup effect for a human driver |
| --- | --- |
| None | Standard pickup behavior |
| Pit Crew | Cash or a charge also restores up to 2 HP, limited by the installed armor. |
| Reserve | Cash or repair also restores one charge of the Y button item (P1 key S, SNES X), limited by installed capacity. That gives the minigun up to six rounds. |

The original pickup reward still applies. The added ability travels with the driver. Old drivers default to None. The invitation preview includes names and abilities. Only joined participants receive the portrait and voice data needed for the session.

## 5F · Modes and progression

| Mode | Finish condition |
| --- | --- |
| Career | Race one division per world at the selected difficulty. Meet the qualifying score to travel or claim the final trophy. |
| Points Cup | Race 1–12 rounds. First through fourth earn 400, 200, 100 and 0 points. Most points wins, then most wins, then the better finish in the last race. |
| Win Chase | The first team to reach 1–12 wins takes the tour. Four teams can need up to 45 races for a target of 12. |

A schedule chooses **where** you race. The game mode chooses **when** the competition ends. A short schedule repeats. Selecting Points Cup while a schedule is active initially sets the target to its length. Check the target again after editing a schedule.

Both tours track all four seats. Computer teams can win. The next boss inherits the previous boss's seat and standings. A human earns $5,000 for the second consecutive podium and each one thereafter. A fourth place or quitting resets the streak. Official placings still count for team points. Wallets receive normal race prizes before the final screen appears.

Tours keep the whole group together through automatic division reviews. A late start can repeat the final division until the tour is decided. Original career qualification requirements apply in Career mode. Choosing a vehicle or game mode leaves computer difficulty alone.

## Runtime and save compatibility

* [Fleet](../game/runtime/rnr_fleet.c) checks the compact RNF1 assignments and tuning records before installing them. RNF2 appends five 12-byte dealer records for equipment, armor, capacities and paint masks, even if there are no Fleet designs. RNF3 includes a sixth record for the Pocket Rocket. The engine validates the whole configuration before applying it and binds it to the saved state. The browser generates [vehicle art](../web/coachwork.js) once at load. [The native renderer](../game/frontend/web/rnr_views.c) composites these frames with scenery, other drivers and effects. No body images need to cross the network.
* [Driver abilities](../game/runtime/rnr_roster.c) run at pickup removal in the simulation. The existing driver payload stores an optional ability beside the role and HD flag. Drivers without an ability retain their prior bytes.
* [Tour scoring](../game/runtime/rnr_tour.c), [session state](../game/frontend/web/rnr_session.c), settlement and promotion run in WebAssembly. The browser draws standings from a read-only view. Stock sessions keep the version 2 slot. Tours add a 112-byte version 3 record for race count, phase, participants, points, wins, streaks, bonuses and winner. Rules and active fleet data are checked on restore.
* The local game stores one quicksave per tuning, lap, driver, fleet and mode combination. Speed, circuit and championship selection restore from the save itself. A named preset lets you return to the matching rules later. The family site has a separate library and stores the original rules with each career. A replacement player takes over the same seat. [Earlier verified engines](FAMILY-RUNTIME.md#resuming-a-career) use replay and hash checks. A checkpoint from a different build is never substituted.
* The browser editor accepts JSON up to 64 KiB without custom drivers and 192 KiB with them. A separate size check ensures the rules and preview fit the invitation. If necessary, remove unused tracks or shorten audio. A preset includes neither the game library nor a career.

## Local verification

Build both browser targets first. Use the [family testing setup](FAMILY-RUNTIME.md#reproduce-locally) with Playwright, the local Worker dependencies and private test data. All commands below run locally.

```powershell
node --test server/*.test.mjs scripts/*.test.mjs
node scripts/fleet-check.mjs
node scripts/prize-wheel-check.mjs
node scripts/prize-wheel-check.mjs --local
node scripts/vulcan-check.mjs
node scripts/rocket-tilt.mjs
node scripts/rocket-remaster.mjs --screenshots
node --test scripts/bodywork.test.mjs
node scripts/model-remaster.mjs --screenshots
node scripts/vehicle-kit-check.mjs
node scripts/password12.mjs
node scripts/dealer-paints.mjs --screenshots
node server/check-vehicle-editor.mjs
node scripts/family-simulation-test.mjs --vulcan --mesh --full-race --verify-audio --objects
node scripts/family-simulation-test.mjs --vehicles --mesh --full-race --verify-audio --objects
node scripts/custom-voices-test.mjs
node scripts/roster-test.mjs --creator
node scripts/tour-check.mjs
node scripts/course-check.mjs
node scripts/series-check.mjs
node scripts/phase1-parity.mjs
node scripts/family-simulation-test.mjs --single-view --championship --tour
node server/check-motorsport.mjs
node server/check-track-editor.mjs
node server/cloudflare/family-stage.mjs
node server/cloudflare/family-preflight.mjs
node server/cloudflare/family-editor-check.mjs
node server/check-family.mjs --worker --race --championship --creator --library --backup
node server/check-family-four.mjs --worker --race --mixed-graphics --tour
node server/check-family-four.mjs --worker --race --mixed-graphics --dynamite
node server/check-family-four.mjs --worker --race --mixed-graphics --dynamite --custom-damage
```

The Switchback replay drives a real one-lap race through 16 checkpoints. The local browser test restores that winner. The long tour tests supply controlled finish orders after the grid to check ties, streaks, quitting, promotion, replay and final saves. The network checks use separate browser contexts on loopback. A phone-sized viewport tests the layout. Physical device performance and long-distance network quality need separate measurements.
