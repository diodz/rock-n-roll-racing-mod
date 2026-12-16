# Phase 15A audio data and timing

The [score decoder](../scripts/assetlib/score15.py) reads the verified US browser library in memory. Run these commands from the repository root.

```powershell
python -m scripts.assetlib.score15
python -m unittest scripts.assetlib.test_score15 scripts.assetlib.test_audio
```

The first command prints a JSON inventory of songs, timing values, effect slots, sample mappings, loop points and speech clip lengths. It writes no files. The tests include synthetic scores and corruption checks. The full inventory and reference comparisons run when `.local/build/game.rnrlib` is available. The existing library check verifies the SHA-256 digest before any data is used.

For playback checks, run `python -m scripts.assetlib.compare15` with the verified private library. To test the native audio bridge from a configured desktop CMake build, run the following commands with the path to that build.

```powershell
cmake --build <build> --target test_rnr_audio15 --config Release
ctest --test-dir <build> -C Release -R rnr_audio15 --output-on-failure
```

The first CTest uses synthetic banks and checks checkpoint rejection. If the local library exists at configure time, CTest also runs `rnr_audio15_library` to compare stereo output and checkpoint bytes across replay and cold restore. Both tests keep all PCM samples in memory.

Use `Score` directly for ordered events. `fetch(tick, channel, address)` reports each instruction fetched from the **score**. `control(tick, channel, name, operands)` decodes the command type and retains its parameter bytes. `note(tick, channel, note, duration, sample, index, timer, key_on)` includes rests and tied notes. The optional callbacks let tests compare playback decisions without publishing audio, sheet music or raw programs. The native mixer handles the stereo waveform.

## Bank layout

The [loader](../game/frontend/web/rnr_sound.c) starts at logical file offset `$10000`. Each upload begins with three little-endian words giving payload length, destination and entry point. Addresses below refer to the 64 KiB audio memory image unless marked otherwise.

| Selector | Destination | Bytes | Purpose |
| --- | --- | ---: | --- |
| 0 | `$0400` | 4,032 | Reference driver, pitch and initialization tables |
| 1 | `$3800` | 49,936 | Sample directory, tuning and BRR data |
| 2 | `$1400` | 1,105 | Channel setup, envelopes and effect programs |
| 3–7 | `$2000` | Varies | One score at a time |

The eight records end at logical file offset `$20B49`. The 41 little-endian 24-bit offsets there delimit 40 BRR clips, relative to that directory. Each nine-byte block yields 16 samples. Only the final block of each clip may have its end bit set. Clip IDs 13–27 are driver names. [Native commentary](../game/frontend/web/rnr_callouts.c) plays the stock clips and custom names separately from music. Its playback increment is 1,149 per 4,096, the pitch of the stream effect.

Sample entry `i` holds two little-endian addresses at `$3800 + 4*i`, the start and loop target. The loop address must be block-aligned relative to the start. The terminal block's second flag bit determines whether to loop. Sample 0 starts at `$3900` and shares its initial silent data with sample 35. The reference voice stream writes a ring of 88 BRR blocks ending just before `$3C18` and sets the loop/end flags at `$3C0F`. The inventory describes the unmodified upload.

## Music

Host command 1 with parameter 2 selects the loaded score. Each of the eight channel entries starts with a jump at `$2000 + 3*i`. Music occupies voices 0–5. The two remaining entries stop, freeing voices for effects. The driver also copies 252 bytes from `$2018` to `$142B`. Seven-byte envelope records are indexed from `$1424`, with slot zero in the permanent bank. Only entries actually referenced by each score determine its envelope set.

| Bank | Listening label | First timer | Timer range | Loop in driver ticks |
| --- | --- | ---: | ---: | ---: |
| 3 | Highway Star | 185 | 168–185 | 12,800 |
| 4 | Peter Gunn | 176 | 157–176 | 8,448 |
| 5 | Born to Be Wild | 162 | 160–162 | 11,842 |
| 6 | Bad to the Bone | 200 | 195–200 | 5,568 |
| 7 | Paranoid | 235 | 230–235 | 6,144 |

The period is the number of ticks between consecutive backward jumps in the same channel. All six playing channels have the same period within each song, although their introductions can differ in length. Bank 5 voice 0 and bank 6 voice 2 use flag 1 to synchronize other channels. A waiting channel polls once per tick.

The initial timer target is 133. Timer 2 increments every 16 sound clocks and the driver consumes four timer events per tick. At a steady target `t` the nominal tick rate is `1,025,279.8698 / (64 * t)` Hz using the [project clock](../game/runtime/v10_2_audio/sc_audio_clock_profile.h). Timer zero means 256. Tempo changes apply to all voices and preserve the timer stages. Exact DSP write times depend on work within the tick and the host command's arrival time.

## Score commands

A channel decrements its byte countdown each tick. At zero it reads controls until a note, rest, stop or wait yields. Values below `$80` are notes, with zero denoting a rest. A nonzero default duration omits the duration byte after the note. An explicit zero duration lasts 256 ticks. The channel stack has 16 bytes for return addresses (two bytes each) and counted loops (three). The decoder bounds the stack, all jumps, variable-length tables and consecutive non-yielding controls.

These 37 controls cover the reached US programs. The reference dispatch table is at `$0D32`. The decoder rejects unrecognized controls.

| Hex | Meaning |
| --- | --- |
| 80–83 | Stop, jump to absolute address, call absolute address, return |
| 84, 85 | Start a counted loop, repeat or pop the loop |
| 86, 88, 89 | Set default duration, signed transposition, sample number |
| 8C, 8D | Gain curve (speed and pointer), pitch offset |
| 8E, 8F, 91 | Begin positive or negative vibrato (delay, step, period), disable vibrato |
| 90, 94, 95 | Glide toward pitch, slide by note steps, disable note slide |
| 92, 93 | Set release relative to the note start or end |
| 97, 9B, 9C | Select envelope, re-enable its restart, hold across notes |
| 9E, 9F | Retrigger sample or continue legato |
| A2 | Inline envelope (step interval, initial level, attack length, peak, decay length, sustain, release length) |
| A4 | Choose a subroutine from a count followed by little-endian pointers |
| A5, A6, A7, A9 | Set, clear, jump if set or wait for a shared flag |
| B0, B3, B4 | Fade, level and pan, pan step |
| B5, B6 | Start a secondary effect, set timer target |
| B8, B9 | Wait for voice stream end, play a parameterized note |

For nonzero notes the transposed index is the byte sum of the note, channel transpose and signed adjustment at `$3898 + sample`. The base pitch uses the low and high bytes at `$12C9 + index` and `$131E + index`. With the fine adjustment at `$38BD + sample`, the pitch target equals `base + floor(base * fine / 256)`. Vibrato, slide, detune and glide affect playback after this calculation.

## Effects and timing

Command 2 selects one of 32 slots referencing 25 distinct programs. Low and high pointer bytes are at `$152E + slot` and `$154E + slot`. The low seven bits at `$156E + slot` give priority. Unless the high bit permits duplicates, a matching active slot restarts in place. Otherwise the highest-numbered free channel wins. When all are busy the lowest priority wins replacement, breaking ties in favor of the lowest channel index. A weaker new effect is discarded. Music has priority 255.

* Slot 0 uses sample 0 and waits for the stream-end signal. Its priority is 50.
* Slot 10 chooses one of three tire squeals. The driver shifts a 32-bit state seeded with `$1B09133A` left eight times, inserting the XOR of bits 27 and 30 each time. The high byte multiplied by the choice count and divided by 256 selects the variation.
* Slot 19 starts 20. Both wait on flag 11. Slot 27 starts 28 and uses flag 13. Command 11 sets a flag from the host.
* Slots 29 and 30 clear flag 15. Slot 31 sets it and loops while it remains set. Host commands 12 and 13 update the note at `$1191` and glide at `$1842`.

The host writes the parameter to port 3, then the command with alternating phase bits `$40` and `$80` to port 2. The driver acknowledges the phase before dispatch. It polls between channels, including during the final register writes. A command accepted after processing channel 0 can start voices 1–7 in that same tick. At `$069B` the driver advances the clock, publishes the previous key-on and noise masks, processes all channels, sends the key-off mask and master volumes, writes the active channels' left and right level, pitch, source and gain, then clears key-off.

## Reference comparisons

The [tests](../scripts/assetlib/test_score15.py) compare hashes of independently observed events from the project's generated static driver. The five songs contributed 114,097 sequence fetches and 47,753 note/rest events. The 32 effects contributed 3,636 fetches and 201 notes/rests. Separate checks cover the two nondefault random variations, externally released waits and motor shutdown. These are sequence checks. Audio waveform, rollback and playback performance need their own checks.

To reproduce the reference with the [offline preview harness](../scripts/assetlib/audio_core/preview.cpp), use a temporary build and a trace callback. Keep all captures private.

1. Use its normal power-on, acknowledgment, 50 ms delay and command setup. Start recording immediately before the commands. Start the tick counter at zero and increment on entry to `$069B`. The first partial tick starts at voice 1 for the music command under this setup.
2. At `$092F` record the tick, channel `X/2` and little-endian pointer at `$30+X` as `<IBH`. Save accumulator A at `$0C4D` as the note. At `$0D24` record `<I7B` with tick, channel, note, duration (A), sample (`$20+X`), index (`$2B0+X`, zero for rests), timer 2 target and key-on (nonzero note and zero `$2F0+X`).
3. Use fresh instances for selectors 3–7 in order and slots 0–31 in order using selector 3. For slot 31 send command 12 with 1 and command 13 with 3 first. Capture ticks 0–30,100 inclusive for songs and 0–600 inclusive for effects.
4. Feed each case's packed fetches followed by its packed note events into one SHA-256 for songs and a separate SHA-256 for effects. The tests contain the resulting two digests. No private bank or full event log goes into the repository.
