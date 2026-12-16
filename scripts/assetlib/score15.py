"""Offline music and sound event decoder for the private US browser library.

Run with python -m scripts.assetlib.score15. The JSON report contains metadata
only. The decoder consumes score data directly, without executing the driver.
"""
from __future__ import annotations

from collections import Counter
from dataclasses import dataclass, field
import json
import struct

from . import audio, library
from .catalog import VOICE_TABLE, voice_span, word


# Only commands reachable from the five US scores and 32 effect slots.
# Operand lengths exclude the opcode and any variable-length data.
CONTROLS = {
    0x80: ('stop', 0), 0x81: ('jump', 2), 0x82: ('call', 2), 0x83: ('return', 0),
    0x84: ('repeat', 1), 0x85: ('next', 0), 0x86: ('duration', 1),
    0x88: ('transpose', 1), 0x89: ('sample', 1), 0x8c: ('gain_curve', 3),
    0x8d: ('detune', 1), 0x8e: ('vibrato_up', 3), 0x8f: ('vibrato_down', 3),
    0x90: ('glide', 1), 0x91: ('vibrato_off', 0), 0x92: ('release_after', 1),
    0x93: ('release_before', 1), 0x94: ('slide', 2), 0x95: ('slide_off', 0),
    0x97: ('envelope', 1), 0x9b: ('restart_envelope', 0), 0x9c: ('hold_envelope', 0),
    0x9e: ('retrigger', 0), 0x9f: ('legato', 0), 0xa2: ('inline_envelope', 7),
    0xa4: ('random_call', 1), 0xa5: ('set_flag', 1), 0xa6: ('clear_flag', 1),
    0xa7: ('jump_if_set', 3), 0xa9: ('wait_flag', 1), 0xb0: ('fade', 1),
    0xb3: ('level_pan', 2), 0xb4: ('pan_step', 1), 0xb5: ('start_effect', 1),
    0xb6: ('tempo', 1), 0xb8: ('wait_voice', 0), 0xb9: ('parameter_note', 1),
}


def private_audio():
    """Load the verified library and retain logical offsets for assetlib."""
    data = library.prepare()
    start, end = library.BLOCKS[2]
    at = 12 + 8 * struct.unpack_from('<I', data, 8)[0]
    for row in range(12, at, 8):
        offset, size = struct.unpack_from('<II', data, row)
        if offset == start and size == end - start:
            return bytes(start) + data[at:at+size]
        at += size
    raise ValueError('Missing audio section')


def sample_table(image, limit):
    """Decode the 38 directory entries, including the shared stream buffer."""
    samples = []
    for i, name in enumerate(audio.TIMBRES):
        start, loop = struct.unpack_from('<HH', image, 0x3800 + 4*i)
        end = start
        while end + 9 <= limit and not image[end] & 1:
            end += 9
        if not 0x3900 <= start <= loop <= end or end + 9 > limit or (loop-start) % 9:
            raise ValueError(f'Invalid sample {i}')
        samples.append(dict(id=i, name=name, frames=16*((end-start)//9+1),
                            loop=16*((loop-start)//9) if image[end] & 2 else None,
                            transpose=struct.unpack_from('b', image, 0x3898+i)[0],
                            fine=image[0x38bd+i]))
    return samples


def voice_table(data):
    clips = []
    first = VOICE_TABLE + 3*(1 + len(audio.CALLS))
    for i, name in enumerate(audio.CALLS):
        start, end = voice_span(data, i)
        if start != first or not start < end <= len(data) or (end-start) % 9:
            raise ValueError(f'Invalid speech boundaries for clip {i}')
        if any(bool(data[p] & 1) != (p == end-9) for p in range(start, end, 9)):
            raise ValueError(f'Bad BRR termination in clip {i}')
        clips.append(dict(id=i, name=name, frames=16*((end-start)//9)))
        first = end
    return clips


@dataclass
class Channel:
    pc: int
    slot: int = -1
    priority: int = 255
    due: int = 0
    stack: list = field(default_factory=list)
    sample: int = 0
    transpose: int = 0
    duration: int = 0
    legato: bool = False

    def push(self, address, count=None):
        # Each channel owns a 16-byte position stack. A counted loop uses
        # three bytes and a subroutine call uses two.
        if sum(2 + (n is not None) for _, n in self.stack) + 2 + (count is not None) > 16:
            raise ValueError('Score stack overflow')
        self.stack.append((address, count))

    def pop(self, loop):
        if not self.stack or (self.stack[-1][1] is not None) != loop:
            raise ValueError('Mismatched loop or return')
        return self.stack.pop()


class Score:
    """Walk one score in driver ticks, with shared flags and priority slots.

    `fetch` receives (tick, channel, address), `control` receives (tick, channel,
    control name, operands) and `note` receives (tick, channel,
    note, duration byte, sample, transposed index, timer, key-on). Callbacks
    are optional and run in playback order, including rests and legato notes.
    """
    def __init__(self, image, song_size, sound_size, *, fetch=None, control=None, note=None):
        if len(image) != 65536 or not 24 <= song_size <= 0x1800 or not 0x18e < sound_size <= 0xc00:
            raise ValueError('Invalid audio bank shape')
        self.image = image
        self.song_end = 0x2000 + song_size
        self.sound_end = 0x1400 + sound_size
        self.fetch, self.control, self.note = fetch, control, note
        self.voices = [None] * 8
        self.tick = 0
        self.tempo = 133
        self.flags = 0
        self.random = 0x1b09133a
        self.stream_done = False
        self.parameter = image[0x1191]
        self.motor_glide = image[0x1842]
        self.controls = Counter()
        self.samples = set()
        self.envelopes = set()
        self.children = set()
        self.tempos = set()
        self.notes = 0
        self.loop_ticks = [[] for _ in self.voices]

    def start_song(self, *, first_voice=0):
        # A command accepted partway through a tick only advances the
        # remaining channels. All eight are live again on the next tick.
        if not 0 <= first_voice <= 8:
            raise ValueError('Invalid starting voice')
        for i in range(8):
            p = 0x2000 + 3*i
            if self.image[p] != 0x81 or not 0x2018 <= word(self.image, p+1) < self.song_end:
                raise ValueError(f'Invalid music entry for channel {i}')
            self.voices[i] = Channel(p, due=self.tick + int(i < first_voice))

    def effect(self, slot):
        if not 0 <= slot < 32:
            raise ValueError('Invalid effect ID')
        pointer = self.image[0x152e+slot] | (self.image[0x154e+slot] << 8)
        if not 0x158e <= pointer < self.sound_end:
            raise ValueError(f'Invalid effect pointer {slot}')
        rank = self.image[0x156e+slot]
        # Same effect restarts in place unless bit 7 permits layering.
        selected = None
        if not rank & 128:
            selected = next((i for i in reversed(range(8))
                             if self.voices[i] and self.voices[i].slot == slot), None)
        if selected is None:
            selected = next((i for i in reversed(range(8)) if not self.voices[i]), None)
        if selected is None:
            selected = min(range(8), key=lambda i: self.voices[i].priority)
            if self.voices[selected].priority > (rank & 127):
                return None
        self.voices[selected] = Channel(pointer, slot, rank & 127, self.tick)
        return selected

    def _choose(self, count):
        for _ in range(8):
            bit = ((self.random >> 27) ^ (self.random >> 30)) & 1
            self.random = ((self.random << 1) | bit) & 0xffffffff
        return ((self.random >> 24) * count) >> 8

    def pitch(self, index, sample):
        """Pitch target before glide, detune, slides and vibrato."""
        if not 1 <= index <= 86 or not 0 <= sample < len(audio.TIMBRES):
            raise ValueError('Invalid pitch or sample')
        base = self.image[0x12c9+index] | (self.image[0x131e+index] << 8)
        return base + ((base * self.image[0x38bd+sample]) >> 8)

    def envelope(self, index):
        """Read the seven gain parameters as installed by a song command."""
        if not 0 <= index <= 36 or (index and 0x2018 + 7*index > self.song_end):
            raise ValueError('Unknown envelope')
        p = 0x2018 + 7*(index-1) if index else 0x1424
        return tuple(self.image[p:p+7])

    def run(self, ticks):
        """Continue the score, allowing external flag and parameter changes between calls."""
        for _ in range(ticks):
            for i, ch in enumerate(self.voices):
                if ch and ch.due <= self.tick:
                    self._step(self.tick, i, ch)
            self.tick += 1

    def command(self, command, value):
        """Apply the driver's external effect controls without changing image bytes."""
        if not 0 <= value < 256:
            raise ValueError('Invalid host parameter')
        if command == 2:
            return self.effect(value)
        if command == 11 and value < 64:
            self.flags |= 1 << value
        elif command == 12 and value < 128:
            self.parameter = value
        elif command == 13:
            self.motor_glide = value
        else:
            raise ValueError('Unsupported host command')

    def _step(self, tick, i, ch):
        low, high = (0x2000, self.song_end) if ch.slot == -1 else (0x158e, self.sound_end)
        data = self.image

        def check(p, size=1):
            if not low <= p or p + size > high:
                raise ValueError(f'Score access outside bank at {p:#x}')

        # Control commands execute immediately. A corrupt branch must never
        # hang the audit, even if it keeps pushing and popping valid frames.
        for _ in range(1024):
            pc = ch.pc
            check(pc)
            if self.fetch:
                self.fetch(tick, i, pc)
            op = data[pc]
            ch.pc += 1
            if op >= 0x80:
                if op not in CONTROLS:
                    raise ValueError(f'Unknown score control {op:#x} at {pc:#x}')
                name, size = CONTROLS[op]
                self.controls[name] += 1
                check(ch.pc, size)
                arg = data[ch.pc] if size else None
                if op == 0xa4:
                    if not 0 < arg <= 128:
                        raise ValueError('Invalid choice table size')
                    check(ch.pc+size, 2*arg)
                    for j in range(arg):
                        check(word(data, ch.pc+size + 2*j))
                if self.control:
                    end = ch.pc + size + (2*arg if op == 0xa4 else 0)
                    args = ((self.motor_glide,) if op == 0x90 and ch.pc == 0x1842
                            else tuple(data[ch.pc:end]))
                    self.control(tick, i, name, args)
                ch.pc += size
            if op < 0x80 or op == 0xb9:
                if op == 0xb9:
                    if arg >= 16 or not 0 <= self.parameter < 128:
                        raise ValueError('Invalid dynamic note')
                    op = data[0x1191+arg] if arg else self.parameter
                    if op >= 128:
                        raise ValueError('Invalid parameter note')
                duration = ch.duration
                if not duration:
                    check(ch.pc)
                    duration = data[ch.pc]
                    ch.pc += 1
                index = 0
                if op:
                    index = (op + ch.transpose + data[0x3898+ch.sample]) & 255
                    self.pitch(index, ch.sample)
                    self.samples.add(ch.sample)
                    self.notes += 1
                if self.note:
                    self.note(tick, i, op, duration, ch.sample, index, self.tempo,
                              int(bool(op) and not ch.legato))
                ch.due = tick + (duration or 256)
                return
            if op == 0x80:
                self.voices[i] = None
                return
            if op == 0x81:
                ch.pc = word(data, pc+1)
                if ch.slot == -1 and ch.pc <= pc:
                    self.loop_ticks[i].append(tick)
            elif op == 0x82:
                ch.push(ch.pc)
                ch.pc = word(data, pc+1)
            elif op == 0x83:
                ch.pc, _ = ch.pop(False)
            elif op == 0x84:
                ch.push(ch.pc, arg or 256)
            elif op == 0x85:
                address, count = ch.pop(True)
                if count > 1:
                    ch.push(address, count-1)
                    ch.pc = address
            elif op == 0x86:
                ch.duration = arg
            elif op == 0x88:
                ch.transpose = arg
            elif op == 0x89:
                if arg >= len(audio.TIMBRES):
                    raise ValueError('Unknown sample')
                ch.sample = arg
            elif op == 0x8c:
                curve = word(data, pc+2)
                check(curve)
                if not any(b >= 128 for b in data[curve:min(curve+256, high)]):
                    raise ValueError('Unterminated gain curve')
            elif op == 0x97:
                self.envelope(arg)
                self.envelopes.add(arg)
            elif op in (0x9e, 0x9f):
                ch.legato = op == 0x9f
            elif op == 0xa4:
                ch.push(ch.pc + 2*arg)
                ch.pc = word(data, ch.pc + 2*self._choose(arg))
            elif op in (0xa5, 0xa6, 0xa7, 0xa9):
                if arg >= 64:
                    raise ValueError('Invalid synchronization bit')
                mask = 1 << arg
                if op == 0xa5:
                    self.flags |= mask
                elif op == 0xa6:
                    self.flags &= ~mask
                elif op == 0xa7:
                    dest = word(data, pc+2)
                    check(dest)
                    if self.flags & mask:
                        ch.pc = dest
                elif not self.flags & mask:
                    ch.pc, ch.due = pc, tick+1
                    return
            elif op == 0xb5:
                self.children.add(arg)
                self.effect(arg)
                if self.voices[i] is not ch:
                    raise ValueError('Recursive effect replacement')
            elif op == 0xb6:
                self.tempo = arg
                self.tempos.add(arg)
            elif op == 0xb8:
                if self.stream_done:
                    self.stream_done = False
                    self.voices[i] = None
                else:
                    ch.pc, ch.due = pc, tick+1
                return
            # Other controls only modify channel synthesis. Their lengths
            # are checked above. Rendering belongs to the native mixer.
        raise ValueError('Non-yielding score')


def report(data):
    banks = audio._banks(data)
    images = {i: audio._aram(data, banks, i) for i in range(3, 8)}
    effects = banks[2]['source']['length']
    result = dict(samples=sample_table(images[3], 0x3800 + banks[1]['source']['length']),
                  voices=voice_table(data), music=[], effects=[])
    for bank, title in enumerate(audio.SONGS, 3):
        score = Score(images[bank], banks[bank]['source']['length'], effects)
        score.start_song()
        score.run(30101)
        periods = {b-a for ticks in score.loop_ticks for a, b in zip(ticks, ticks[1:])}
        if len(periods) != 1 or any(len(t) < 2 for t in score.loop_ticks[:6]) or any(score.loop_ticks[6:]):
            raise ValueError(f'Inconsistent loop in bank {bank}')
        result['music'].append(dict(selector=bank, name=title, loopTicks=periods.pop(),
                                    timers=sorted(score.tempos), samples=sorted(score.samples),
                                    envelopes=sorted(score.envelopes), controls=sorted(score.controls)))
    for slot, title in enumerate(audio.SOUNDS):
        score = Score(images[3], banks[3]['source']['length'], effects)
        if slot == 31:
            score.command(12, 1)
            score.command(13, 3)
        voice = score.effect(slot)
        ch = score.voices[voice]
        start = ch.pc
        score.run(601)
        result['effects'].append(dict(slot=slot, name=title, program=start, priority=ch.priority,
                                     samples=sorted(score.samples), children=sorted(score.children),
                                     controls=sorted(score.controls)))
    return result


if __name__ == '__main__':
    print(json.dumps(report(private_audio()), indent=2, ensure_ascii=True))
