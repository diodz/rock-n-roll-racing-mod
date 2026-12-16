"""Private US audio banks, raw BRR, and previews from the game's static APU."""
from __future__ import annotations

from array import array
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import shutil
import struct
import subprocess
import sys
import wave

from .catalog import ROOT, VOICE_TABLE, slug, span, voice_span, word, write


DSP_RATE = 32040
# Pitch measured at key-on for source 0, sound program 0 ($158E).
VOICE_PITCH = 1149
VOICE_RATE = round(DSP_RATE * VOICE_PITCH / 4096)
DRIVER = Path(__file__).with_name('audio_core')
BUILD = ROOT / '.cache/audio-preview'
NAMES = (
    'Olaf', 'Ivanzypher', 'Cyberhawk', 'Katarina Lyons', 'Snake Sanders',
    'Roadkill Kelly', 'Butcher Icebone', 'J.B. Slash', 'Ragewortt', 'Jake Badlands',
    'Grinder X19', 'Viper Mackay', 'Rip', 'Shred', 'Tarquinn',
)
# Listening labels for the native arrangements, not text stored in the bank.
SONGS = ('Highway Star', 'Peter Gunn', 'Born to Be Wild', 'Bad to the Bone', 'Paranoid')
CALLS = (
    'Wipeout!', 'Ouch!', 'Holy Toledo!', 'Unleashes hot fury', 'Looks lost out there',
    'Is dominating the race', 'Is headed the wrong way', 'Hits the warp', 'Whoa!',
    'Powers up', 'Finishes second', 'Takes a weak third', 'Is in another time zone',
    'Olaf', 'Ivan', 'Hawk', 'Kat', 'Snake', 'Roadkill', 'Butcher', 'Slash', 'Rage',
    'Jake', 'Grinder', 'Viper', 'Rip', 'Shred', 'Tarquinn',
    'Launches himself', 'Scores a first place knockout!', 'Gets hammered',
    'Should avoid mines', 'Lights ’em up', 'Jams into first', 'Fades into last',
    'Spinout!', 'Last lap', 'Is about to blow', 'The stage is set, the green flag drops!',
    'Let the carnage begin!',
)
SOUNDS = (
    'Announcer stream', 'Menu blip', 'Confirm', 'Cancel', 'Rushing blast', 'Heavy impact',
    'Short blast', 'Metallic click', 'Descending zap', 'Long explosion', 'Tire squeal',
    'Burst', 'Collision', 'Stop', 'Stop', 'Rapid burst', 'Deep explosion', 'Stop', 'Stop',
    'Rumbling motor', 'Low drone', 'Click', *(['Stop']*5), 'Motor buzz', 'Chime',
    'Control', 'Control', 'Engine rev',
)
TIMBRES = (
    'Voice stream buffer', 'Distorted guitar', 'Guitar chord', 'Lead guitar', 'High lead',
    'Muted guitar', 'Plucked tone', 'Bass', 'Kick drum', 'Snare drum', 'Tom', 'Short hit',
    'Guitar', 'Bright guitar', 'Sustained chord', 'High sustained tone', 'Cymbal',
    'Bending lead', 'Impact', 'Metal tap', 'Clang', 'Click', 'Noise burst', 'Sine tone',
    'Buzz', 'High tone', 'Screech', 'Plucked bass', 'Brass', 'Hi-hat', 'Bell tone',
    'Kick', 'Sustained lead', 'Round bass', 'Tick', 'Silent lead-in', 'Reed tone', 'Motor',
)


def _prediction(kind, a, b):
    """Half-amplitude DSP history. Match decode_brr_group in project_static_dsp.c."""
    if kind == 1:
        return a + (-a >> 4)
    if kind == 2:
        return 2*a + (-3*a >> 5) - b + (b >> 4)
    if kind == 3:
        return 2*a + (-13*a >> 6) - b + (3*b >> 4)
    return 0


def decode_brr(data: bytes) -> array:
    """Decode exactly one pass of a complete stream, including the final block."""
    if not data or len(data) % 9:
        raise ValueError('BRR needs complete 9-byte blocks')
    pcm = array('h')
    a = b = 0
    for pos in range(0, len(data), 9):
        flags = data[pos]
        if bool(flags & 1) != (pos == len(data)-9):
            raise ValueError('Missing or premature BRR end flag')
        shift, kind = flags >> 4, flags >> 2 & 3
        for value in data[pos+1:pos+9]:
            for nibble in (value >> 4, value & 15):
                n = nibble if nibble < 8 else nibble - 16
                sample = (n << shift) >> 1 if shift < 13 else (-2048 if n < 0 else 0)
                sample += _prediction(kind, a, b)
                # Saturate before doubling, then wrap like a signed int16.
                sample = max(-32768, min(32767, sample))
                b, a = a, ((sample + 16384) & 32767) - 16384
                pcm.append(2*a)
    return pcm


def _encode_block(samples, a, b, first, last):
    """Choose the predictor and scale with least error after DSP reconstruction."""
    best_error = float('inf')
    for kind in range(1 if first else 4):
        for shift in range(12, -1, -1):
            x, y, error, encoded = a, b, 0, 0
            for sample in samples:
                prediction = _prediction(kind, x, y)
                diff = sample - 2*prediction
                n = max(-8, min(7, (diff + ((1 << shift) >> 1)) >> shift))
                value = prediction + ((n << shift) >> 1)
                # Avoid wrapping a loud positive sample to negative, or vice versa.
                if not -16384 <= value <= 16383:
                    break
                error += (sample - 2*value)**2
                if error >= best_error:
                    break
                encoded = (encoded << 4) | (n & 15)
                y, x = x, value
            else:
                best_error = error
                head = (shift << 4) | (kind << 2) | int(last)
                best = bytes([head]) + encoded.to_bytes(8, 'big'), x, y
                if error == 0:
                    return best
    return best  # Filter 0, shift 12 is always representable.


def encode_voice(wav_path: Path, original: bytes) -> bytes:
    """Encode an edited voice without shifting the next directory entry."""
    source = decode_brr(original)
    frames = len(source)
    if original[-9] & 2:
        raise ValueError('Expected a non-looping voice clip')
    try:
        with wave.open(str(wav_path), 'rb') as w:
            if w.getparams()[:4] != (1, 2, VOICE_RATE, frames) or w.getcomptype() != 'NONE':
                raise ValueError(f'Expected mono 16-bit PCM at {VOICE_RATE} Hz with exactly {frames} frames')
            raw = w.readframes(frames)
            if len(raw) != 2*frames:
                raise ValueError('Truncated voice WAV')
    except (EOFError, wave.Error) as exc:
        raise ValueError('Invalid PCM WAV file') from exc
    pcm = array('h', raw)
    if sys.byteorder != 'little':
        pcm.byteswap()
    if pcm == source:
        return original
    result = bytearray()
    a = b = 0
    for pos in range(0, frames, 16):
        block, a, b = _encode_block(pcm[pos:pos+16], a, b, pos == 0, pos == frames-16)
        result.extend(block)
    return bytes(result)


def _wave(path, rate, channels, pcm):
    if isinstance(pcm, array):
        if sys.byteorder != 'little':
            pcm.byteswap()
        pcm = pcm.tobytes()
    with wave.open(str(path), 'wb') as writer:
        writer.setparams((channels, 2, rate, 0, 'NONE', ''))
        writer.writeframes(pcm)


def _banks(rom):
    """All sequential IPL uploads from $82:8000, including later song changes."""
    offset = 0x10000
    banks = []
    for index, address in enumerate((0x400, 0x3800, 0x1400, *([0x2000]*5))):
        length, destination, entry = struct.unpack_from('<HHH', rom, offset)
        if not length or destination != address or entry != (0 if index < 3 else 0x400):
            raise ValueError(f'Unexpected audio upload header {index}')
        banks.append(dict(selector=index, header=offset, address=address, entry=entry,
                          source=span(offset+6, offset+6+length)))
        offset += 6+length
    if offset != VOICE_TABLE:
        raise ValueError('Unexpected end of audio banks')
    return banks


def _content(rom, bank):
    source = bank['source']
    start = source['offset']
    return rom[start:start+source['length']]


def _aram(rom, banks, song):
    memory = bytearray(65536)
    for index in (0, 1, 2, song):
        data = _content(rom, banks[index])
        address = banks[index]['address']
        memory[address:address+len(data)] = data
    return bytes(memory)


def _compile(compare_score=False):
    config = ['-DCMAKE_BUILD_TYPE=Release']
    build = BUILD
    if compare_score:
        build = BUILD.with_name('compare-score')
        config.append('-DRNR_COMPARE_SCORE=ON')
    if sys.platform == 'win32':
        if __package__ == 'scripts.assetlib':
            from scripts.dev import toolchain
        else:
            from dev import toolchain
        cmake, _, generator = toolchain()
        config += ['-G', generator, '-A', 'x64']
    else:
        cmake = shutil.which('cmake')
        if not cmake:
            raise ValueError('CMake is not installed')
    for args in (['-S', DRIVER, '-B', build, *config],
                 ['--build', build, '--config', 'Release', '--parallel', '4']):
        result = subprocess.run([cmake, *args], capture_output=True, text=True, errors='replace')
        if result.returncode:
            raise ValueError((result.stdout + result.stderr)[-1000:])
    return build / ('Release/audio_preview.exe' if sys.platform == 'win32' else 'audio_preview')


def _render(executable, image, effect, seconds):
    result = subprocess.run([executable, str(effect), str(seconds)],
                            input=image, capture_output=True, timeout=60)
    frames = seconds*DSP_RATE
    if result.returncode or len(result.stdout) < 4*frames + 16:
        raise ValueError('APU preview failed. ' + result.stderr.decode(errors='replace'))
    mask, pitch = struct.unpack_from('<QQ', result.stdout, len(result.stdout)-16)
    used = [f'instrument-{i:02x}' for i in range(38) if mask & (1 << i)]
    if effect == 0 and pitch != VOICE_PITCH:
        raise ValueError('Unexpected pitch for the voice stream')
    pcm = result.stdout[:frames*4]
    if effect >= 0:
        # Trim trailing silence only. Keep a short release after the last sample.
        end = len(pcm.rstrip(b'\0'))
        pcm = pcm[:((end+3)//4 + DSP_RATE//10)*4] if end else b''
    if not pcm.strip(b'\0') and effect < 0:
        raise ValueError('Empty song preview')
    return pcm, used


def _voices(rom, out, add):
    heroes = [*rom[0xaf28:0xaf2f], *rom[0x4356:0x435c], 25, 26]
    if sorted(heroes) != list(range(13, 28)) or voice_span(rom, 0)[0] != VOICE_TABLE+41*3:
        raise ValueError('Unexpected voice directory')
    (out/'audio/banks/voice-pointers.bin').write_bytes(rom[VOICE_TABLE:voice_span(rom, 0)[0]])
    for index, call in enumerate(CALLS):
        start, end = voice_span(rom, index)
        if not VOICE_TABLE < start < end <= len(rom):
            raise ValueError('Unexpected voice sample bounds')
        data = rom[start:end]
        pcm = decode_brr(data)
        path = f'audio/voices/{index:02x}-{slug(call)}'
        (out/(path+'.brr')).write_bytes(data)
        _wave(out/(path+'.wav'), VOICE_RATE, 1, pcm)
        details = dict(command=index, frames=len(pcm), rate=VOICE_RATE, channels=1, bits=16,
                       seconds=round(len(pcm)/VOICE_RATE, 3), pitch=VOICE_PITCH,
                       directoryOffset=VOICE_TABLE+index*3, call=call)
        related = ['sound-00']
        name = call
        if index in heroes:
            details['driver'] = name = NAMES[index-13]
            related.insert(0, f'hero-{heroes.index(index)}')
        add(f'voice-{index:02x}', 'voices', name, path+'.wav', format='WAV',
            editable=True, preview=path+'.wav', attachments=[path+'.brr'],
            source=span(start, end), details=details, related=related)


def _instruments(aram, out, add, bank, usage):
    # Directory 0 shares its zero-filled tail with silent entry 35.
    offset = bank['source']['offset']-0x3800
    limit = 0x3800+bank['source']['length']
    for i, name in enumerate(TIMBRES):
        start = word(aram, 0x3800+4*i)
        loop = word(aram, 0x3802+4*i)
        end = start
        while end+9 <= limit and not aram[end] & 1:
            end += 9
        if not 0x3900 <= start <= loop <= end or end+9 > limit or (loop-start) % 9:
            raise ValueError(f'Invalid BRR directory slot {i}')
        data = aram[start:end+9]
        looped = bool(aram[end] & 2)
        prefix = f'audio/instruments/{i:02x}-{slug(name)}'
        (out/(prefix+'.brr')).write_bytes(data)
        pcm = decode_brr(data)
        asset_id = f'instrument-{i:02x}'
        details = dict(sample=i, aram=f'${start:04X}', frames=len(pcm), looped=looped,
                       loopFrame=(loop-start)//9*16 if looped else None,
                       transpose=struct.unpack_from('b', aram, 0x3898+i)[0],
                       fineTune=aram[0x38bd+i], label='Listening description')
        preview = None
        if i not in (0, 35):
            # BRR carries no fixed rate. Audition at half the DSP rate. Repeat
            # loop blocks with continuous predictor history, never append PCM.
            if looped:
                part = data[loop-start:]
                repeats = max(0, (DSP_RATE//3-len(pcm)) // (len(part)//9*16))
                open_loop = part[:-9] + bytes([part[-9] & ~3]) + part[-8:]
                pcm = decode_brr(data[:loop-start] + open_loop*repeats + part)
            details.update(previewRate=DSP_RATE//2, previewFrames=len(pcm))
            preview = prefix+'.wav'
            _wave(out/preview, DSP_RATE//2, 1, pcm)
        elif i == 35:
            details['role'] = 'Silent lead-in shared with the end of the voice buffer'
        else:
            details['role'] = 'Rewritten by the announcer stream during playback'
        add(asset_id, 'instruments', f'{i:02X} · {name}', prefix+'.brr', format='BRR',
            source=span(offset+start, offset+end+9), editable=False, details=details,
            preview=preview, related=[key for key in usage if asset_id in usage[key]])


def _programs(rom, out, add, banks, aram):
    try:
        executable = _compile()
    except (OSError, ValueError, subprocess.CalledProcessError) as exc:
        print(f'Skipping native song and effect previews. {exc}', file=sys.stderr)
        executable = None

    def preview(path, image, effect, seconds):
        if not executable:
            return None, []
        pcm, used = _render(executable, image, effect, seconds)
        if not pcm:
            return None, used
        _wave(out/path, DSP_RATE, 2, pcm)
        return path, used

    usage = {}
    with ThreadPoolExecutor(max_workers=3) as pool:
        jobs = []
        for selector, name in enumerate(SONGS, 3):
            bank = banks[selector]
            path = bank['path'][:-4]
            data = _content(rom, bank)
            if data[:24:3] != b'\x81'*8:
                raise ValueError('Unexpected song channel table')
            channels = [word(data, i+1) for i in range(0, 24, 3)]
            if any(not 0x2000 <= p < 0x2000+len(data) for p in channels):
                raise ValueError('Invalid song entry point')
            details = dict(selector=selector, aram='$2000', label='Listening identification',
                           channels=[f'${p:04X}' for p in channels])
            key = f'music-{selector:02x}'
            job = pool.submit(preview, path+'.wav', _aram(rom, banks, selector), -1, 30)
            jobs.append((job, key, 'music', name, path+'.bin', details, bank['source'], [path+'.json']))

        # The pointers are split into low bytes, high bytes and priority.
        # Commands can jump or share data. Keep the bank intact for editing.
        offset = banks[2]['source']['offset']-0x1400
        pointers = [aram[0x152e+i] | aram[0x154e+i] << 8 for i in range(32)]
        for i, name in enumerate(SOUNDS):
            pointer = pointers[i]
            if not 0x158e <= pointer < 0x1400+banks[2]['source']['length']:
                raise ValueError('Invalid sound script address')
            key = f'sound-{i:02x}'
            path = f'audio/sounds/{i:02x}-{slug(name)}'
            details = dict(command=2, slot=i, program=f'${pointer:04X}',
                           priority=aram[0x156e+i] & 127, label='Listening description',
                           pointerLow=offset+0x152e+i, pointerHigh=offset+0x154e+i,
                           aliases=[j for j, addr in enumerate(pointers) if addr == pointer and j != i])
            if i == 0:
                details['role'] = 'Announcer playback requires a streamed voice clip'
            elif aram[pointer] == 0x80:
                details['role'] = 'Immediate stop'
            elif i in (29, 30):
                details['role'] = 'Channel control without standalone audio'
            if i == 31:
                details['setupCommands'] = [[12, 1], [13, 3]]
            job = pool.submit(preview, path+'.wav', aram, i, 3)
            jobs.append((job, key, 'sounds', f'{i:02X} · {name}', path+'.json',
                         details, banks[2]['source'], ['audio/banks/02-sounds.bin']))

        for job, key, category, name, path, details, source, attachments in jobs:
            wav, used = job.result()
            if wav:
                with wave.open(str(out/wav), 'rb') as reader:
                    details['previewSeconds'] = round(reader.getnframes()/DSP_RATE, 3)
                details['previewRate'] = DSP_RATE
                details['previewSources'] = used
            elif executable and 'role' not in details:
                raise ValueError(f'Unexpected silence in {name}')
            write((out/path).with_suffix('.json'), details)
            usage[key] = used
            links = list(used) + [f'sound-{i:02x}' for i in details.get('aliases', [])]
            if category == 'music':
                links.append('data-audio')
            if key == 'sound-00':
                links += [f'voice-{i:02x}' for i in range(len(CALLS))]
            add(key, category, name, path, preview=wav, source=source, editable=False,
                format='SPC sequence' if category == 'music' else 'SPC command',
                related=links, details=details, attachments=attachments)
    return usage


def extract(rom: bytes, out: Path, add) -> None:
    """Write source banks and individual assets beneath the private catalog."""
    banks = _banks(rom)
    for folder in ('banks', 'music', 'instruments', 'voices', 'sounds'):
        (out/'audio'/folder).mkdir(parents=True, exist_ok=True)
    for bank, title in zip(banks, ['driver', 'samples', 'sounds', *SONGS]):
        index = bank['selector']
        folder = 'banks' if index < 3 else 'music'
        bank['path'] = f'audio/{folder}/{index:02x}-{slug(title)}.bin'
        (out/bank['path']).write_bytes(_content(rom, bank))
    write(out/'audio/banks/uploads.json', banks)
    _voices(rom, out, add)
    aram = _aram(rom, banks, 3)
    usage = _programs(rom, out, add, banks, aram)
    _instruments(aram, out, add, banks[1], usage)
