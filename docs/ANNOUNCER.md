# Larry’s phrase guide

Larry watches all four cars for position changes, rapid fire, wrong turns and critical damage. Some other lines are reserved for the players. The awards always use the finishing order, including computer drivers.

These rules come from the US SNES game. The addresses below use SNES bank and offset notation. The numbers are the clip IDs in [the audio catalog](../scripts/assetlib/audio.py). A race update normally takes three display frames, about 50 milliseconds. Cooldowns are shared across cars for each cue. A busy announcer can miss an event, even when its cooldown starts. Speech never changes the score or the payout.

## All four cars

| ID | Phrase | Trigger | Cooldown |
|---|---|---|---|
| 3 | Unleashes hot fury | One car sustains rapid forward fire. See the counter below. | 200 updates |
| 33 | Jams into first | Moves into sole first place. | 200 updates |
| 34 | Fades into last | Drops into sole last place. | 200 updates |
| 5 | Is dominating the race | Holds first for 254 updates, about 12.7 seconds, and is the sole leader. | 800 updates |
| 4 | Looks lost out there | Holds last for 254 updates and there is a sole leader. | 800 updates |
| 6 | Is headed the wrong way | A live car crosses the next checkpoint in reverse order. | 200 updates |
| 37 | Is about to blow | A car with 1–3 HP reaches a damage smoke check with room for the effect. | 600 updates |

The position timers start on the grid. The two position-change calls have an initial 120-update delay. The game checks cars in slot order and picks at most one position call per update. See `$80:88D7`, `$81:8A01`, `$92:FB3A–FD0B` and the damage check at `$80:BAFC` and `$92:FB1B`.

### What counts as a burst

Each car has its own counter at `$0232 + car`. Plasma, Sundog and Rogue add five apiece. Every update, before new shots, the game subtracts one from each positive counter and checks for a value of at least six. See `$80:93DC`, `$80:945D`, `$80:94D9` and `$92:FD0C`.

In a controlled run of the original game, shots on frames 2, 14 and 26 left the counter at 5, 6 and 7. The next check on frame 29 saw 6 and requested the driver’s name followed by clip 3. Stopping after two shots leaves only 5 at that check. Five updates apart is too slow to build up a burst. Drivers cannot pool shots. Oil, rear mines, scatter, boosts, jump jets and pickups add nothing.

The mod counts successful forward launches. The SNES increments after its ammo and delay checks, before it tries to allocate the projectile. A failed launch in a full object pool therefore stays silent in the mod.

## Player events

| ID | Phrase | Trigger | SNES routine |
|---|---|---|---|
| 32 | Lights ’em up | A player earns the $1,000 attack bonus for destroying another car. Names the attacker. | `$81:80CC`, `$92:FB9F` |
| 30 | Gets hammered | In solo play the second car knocks out the player with an owned attack. Names the victim. The original skips attackers in slots three and four. | `$81:80CC`, `$92:FB9F` |
| 31 | Should avoid mines | A track mine deals the fatal damage. | `$80:DF9F` |
| 0, 1, 2, 8 | Wipeout! / Ouch! / Holy Toledo! / Whoa! | Player wreck. Every wreck advances the rotating selection, including a rival’s wreck. | `$80:9A52`, `$80:A164` |
| 28 | Launches himself | Reaches at least 48 pixels above the road. The jump button alone is insufficient. Cooldown of 600 updates. | `$92:FBCB` |
| 7 | Hits the warp | Enters a speed strip of type 3 or 4. Nitro alone is silent. Cooldown of 100 updates. | `$81:C493–C4B9` |
| 35 | Spinout! | Starts slipping on a type 1 surface. The car must be susceptible to slipping and its speed byte must be at least 10. Cooldown of 600 updates. | `$81:C406–C41B` |
| 9 | Powers up | Lap refill with two or three laps left and the low three frame-counter bits clear. Excludes demos and ordinary pickups. | `$81:804C`, `$92:FAFA` |
| 36 | Last lap | Crosses the line with one lap remaining. | `$80:B63C` |

The original distinguishes all-car calls at `$92:FAD2` from player checks at `$80:FB70` and `$80:F9AD`. The mod extends the player checks and bonus call to human drivers in seats three and four. A CPU-versus-CPU knockout never gives a player attack credit.

## Countdown and awards

| ID | Phrase | Trigger |
|---|---|---|
| 38, 39 | The stage is set, the green flag drops! / Let the carnage begin! | Alternate at countdown 40, starting with clip 38. |
| 29 | Scores a first place knockout! | Winner’s award appears. |
| 10 | Finishes second | Second-place award appears. |
| 11 | Takes a weak third | Third-place award appears. |
| 12 | Is in another time zone | After the third award settles and Larry finishes speaking, if the results screen is still open. Fourth has no prize card. |

The countdown selector is at `$80:8AE3`. The awards sequence at `$81:FD55` uses the placement table at `$81:FF0C`. Crossing the line or coasting after the race never starts a placement call. In the mod, the three cards start on results frames 1, 161 and 252. Fourth place waits until at least frame 320. A long name can delay the next call.

Clips 13–27 are names, in order from Olaf, Ivan, Hawk, Kat, Snake, Roadkill, Butcher, Slash, Rage, Jake, Grinder, Viper, Rip and Shred to Tarquinn. The game looks up the car’s name at `$020C + car`. Custom drivers use their own recordings.

## Verification

The reference was a local US image with SHA-256 `9d721753301278325c851f1843d669a697aed757dcf6495a31fc31ddf664b182`. The rules were traced in the original routines. Controlled runs checked rapid fire and the solo knockout restriction. The mod processes events once per race update, so simultaneous events can compete for the voice differently.

Run `python scripts/dev.py test` for the synthetic event tests. After building Family with a local game library, run `node scripts/announcer-reference.mjs` to reproduce the original burst timing and `node scripts/race-audio.mjs` to check the mod’s mixed audio, AI lead changes, finish and awards, mute and rewind.
