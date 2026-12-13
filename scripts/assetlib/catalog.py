"""Lossless US cartridge inventory. Physical offsets are zero-based, ends exclusive."""
import csv
import hashlib
import json
import re
import struct
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DIRECTORY = 0x98000
FRAME_BASE = 0x50000
FRAME_SIZE = 0x480
VOICE_TABLE = 0x20b49
TEXT = 0xdfb6
SIZE = 1 << 20

# Verified physical ranges, ends exclusive. Keep actual table boundaries here:
# some accessors use a biased base that points inside the preceding routine.
GAME_TABLES = {
    'career schedule and song rotation': (0x29e,0x2f7),
    'resource destinations': (0x639,0x87d),
    'shared crash frame offsets': (0xbef,0xbf9),
    'respawn headings': (0x19c9,0x19d2),
    'elevation selectors for cell types 4–23': (0x1d80,0x1d94),
    'tilt frame lookup': (0x203a,0x213a),
    'armor health': (0x213a,0x213e),
    'opponent models by division': (0x2181,0x21b1),
    'equipment by model': (0x21b1,0x21c0),
    'collision dispatch for cell types 4–23': (0x248c,0x24b4),
    'respawn X and Y': (0x37b0,0x38b0),
    'planet terrain and effect IDs': (0x431a,0x4356),
    'boss voice IDs': (0x4356,0x435c),
    'race palettes': (0x590d,0x5a2d),
    'HUD digits and heading tables': (0x5b38,0x5b8c),
    'first racing frame by model': (0x5c0c,0x5c16),
    'dealer price offsets': (0x9294,0x9297),
    'dealer stock and prices': (0x929c,0x92f6),
    'showroom palette offsets': (0x9570,0x9576),
    'upgrade text offsets': (0x9667,0x966f),
    'garage menu offsets': (0x9a72,0x9a77),
    'garage cursor positions and navigation': (0x9a7e,0x9b5c),
    'garage slot types': (0x9b5c,0x9b81),
    'part graphics and prices': (0x9b82,0x9be6),
    'driver bonuses and portrait offsets': (0xabed,0xac10),
    'qualification goals and equipment conversion': (0xaf0c,0xaf28),
    'driver voice IDs': (0xaf28,0xaf2f),
    'trigger dispatch for effects 1–7': (0xc3f8,0xc406),
    'trigger zone selectors and bounds': (0xc4fe,0xc51c),
    'model stats, upgrade increments and planet modifiers': (0x966f8,0x96731),
    'opponent difficulty pointers and stat limits': (0x96731,0x96d31),
}


def word(buf, at):
    return struct.unpack_from('<H', buf, at)[0]


def digest(data):
    return hashlib.sha256(data).hexdigest()


def write(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')


def slug(name):
    return re.sub('[^a-z0-9]+', '-', name.lower()).strip('-')


def span(start, end):
    return dict(offset=start, length=end-start, cpu=f'{0x80+start//32768:02X}:{0x8000+start%32768:04X}')


def unpack(rom, pos, limit):
    """$80:83D9. LSB-first flags, 4096-byte zero-filled ring, overlapping references."""
    if pos + 2 > limit or limit > len(rom):
        raise ValueError('Invalid compressed resource bounds')
    size = word(rom, pos)
    pos += 2
    out = bytearray()

    def read():
        nonlocal pos
        if pos >= limit:
            raise ValueError('Truncated compressed resource')
        pos += 1
        return rom[pos-1]

    while len(out) < size:
        flags = read()
        for bit in range(8):
            if len(out) >= size:
                break
            if flags & (1 << bit):
                out.append(read())
            else:
                pair = read() + 256 * read()
                distance = ((len(out)-pair-1) & 4095)+1
                for _ in range(3+(pair >> 12)):
                    out.append(out[-distance] if len(out) >= distance else 0)
    if not size or len(out) != size:
        raise ValueError('Resource output length mismatch')
    return bytes(out), pos


def sources(rom):
    n = word(rom, DIRECTORY)//4
    offsets = [DIRECTORY+word(rom, i)+32768*word(rom, i+2)
               for i in range(DIRECTORY, DIRECTORY+4*n, 4)]
    if n != 187 or offsets[0] != DIRECTORY+4*n or offsets != sorted(set(offsets)):
        raise ValueError('Invalid resource directory')
    resources, entries = {}, []
    for i, start in enumerate(offsets):
        limit = offsets[i+1] if i+1 < n else len(rom)
        data, end = unpack(rom, start, limit)
        if i+1 < n and end != limit:
            raise ValueError(f'Bad resource boundary at {i:02x}')
        resources[i] = data
        entries.append(dict(id=i, **span(start, end), size=len(data),
                            sha256=digest(data), compressedSha256=digest(rom[start:end])))
    return resources, entries


def voice_span(rom, index):
    if not 0 <= index < 40:
        raise ValueError('Invalid clip number')
    p = VOICE_TABLE + index*3
    return tuple(VOICE_TABLE + int.from_bytes(rom[i:i+3], 'little') for i in (p, p+3))


def text_table(rom):
    entries, owners = [], {}
    for i in range((word(rom, TEXT)-TEXT)//2):
        start = word(rom, TEXT+i*2)
        row = dict(id=i, pointer=TEXT+i*2, text=None)
        if start:
            end = rom.index(0, start)+1
            data = rom[start:end-1]
            label = ''.join('\n' if c == 13 else chr(c) if 32 <= c < 127 else f'\\x{c:02X}' for c in data)
            row.update(text=label, source=span(start, end), hex=data.hex(), aliasOf=owners.get(start))
            owners.setdefault(start, i)
        entries.append(row)
    for row in entries:
        start = row.get('source', {}).get('offset')
        if start:
            for other in entries:
                s = other.get('source', {})
                if s and s['offset'] < start < s['offset']+s['length']:
                    row['suffixOf'] = other['id']
                    break
    return entries


def scan(rom):
    resources, entries = sources(rom)
    strings = text_table(rom)
    coverage = bytearray(SIZE)
    labels = ['unresolved', 'CPU instructions', 'audio banks and driver', 'vehicle frames',
              'compressed resources and directory', 'text and pointers', 'game tables', 'header and vectors']

    def mark(begin, end, kind):
        if not 0 <= begin < end <= SIZE or any(c not in (0, kind) for c in coverage[begin:end]):
            raise ValueError(f'Overlapping ranges at {begin:x}..{end:x}')
        coverage[begin:end] = bytes([kind])*(end-begin)

    with (ROOT/'game/docs/V10.2-SCPU-PRODUCTION-MANIFEST.csv').open(encoding='utf-8-sig') as file:
        for row in csv.DictReader(file):
            start = int(row['physical'], 16)
            end = start+int(row['length'])
            if bytes.fromhex(row['bytes']) != rom[start:end]:
                raise ValueError(f'CPU manifest mismatch at {start:x}')
            mark(start, end, 1)
    mark(0x10000, voice_span(rom, 39)[1], 2)
    mark(FRAME_BASE, FRAME_BASE + 230*FRAME_SIZE, 3)
    mark(DIRECTORY, entries[-1]['offset']+entries[-1]['length'], 4)
    mark(TEXT, word(rom, TEXT), 5)
    for row in strings:
        if row['text'] is not None:
            loc = row['source']
            mark(loc['offset'], loc['offset']+loc['length'], 5)
    previous = 0
    for start, end in sorted(GAME_TABLES.values()):
        if start < previous:
            raise ValueError(f'Duplicate game table bytes at {start:x}')
        mark(start, end, 6)
        previous = end
    mark(0x7fc0, 0x8000, 7)
    ranges = []
    for match in re.finditer(rb'(.)\1*', coverage, flags=re.DOTALL):
        start, end = match.span()
        ranges.append(dict(**span(start, end), kind=labels[coverage[start]],
                           sha256=digest(rom[start:end])))
    counts = Counter(coverage)
    return resources, strings, dict(version=1, cartridge=digest(rom), size=len(rom),
        resources=entries, decodedBytes=sum(map(len, resources.values())),
        coverage={name:counts[k] for k, name in enumerate(labels)}, ranges=ranges,
        tables={name:span(start,end) for name,(start,end) in GAME_TABLES.items()})


class Catalog:
    def __init__(self, out):
        self.out = out
        self.items = {}

    def add(self, id, category, name, path, **extra):
        if id in self.items or not re.fullmatch('[a-zA-Z0-9_.-]+', id):
            raise ValueError(f'Duplicate or invalid asset identifier {id}')
        item = dict(id=id, category=category, name=name, path=path, **extra)
        for key in ('path', 'preview'):
            if not item.get(key):
                continue
            rel = Path(item[key])
            if rel.is_absolute() or '..' in rel.parts or not (self.out/rel).is_file():
                raise ValueError(f'Invalid {key} for {id}: {rel}')
            item[key] = rel.as_posix()
        file = self.out/item['path']
        item.setdefault('format', file.suffix[1:].upper())
        item.setdefault('related', [])
        item.update(sha256=digest(file.read_bytes()), bytes=file.stat().st_size)
        self.items[id] = item

    def finish(self, report):
        for item in self.items.values():
            item['related'] = list(dict.fromkeys(i for i in item['related'] if i in self.items and i != item['id']))
        files = {p.relative_to(self.out).as_posix():digest(p.read_bytes())
                 for p in sorted(self.out.rglob('*')) if p.is_file()}
        write(self.out/'manifest.json', dict(version=1, cartridge=report['cartridge'],
            coverage=report['coverage'], decodedBytes=report['decodedBytes'],
            items=list(self.items.values()), files=files))
