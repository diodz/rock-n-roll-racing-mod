"""Make deterministic packs for the validated overrides in runtime/rnr_assets.c."""
import json
import struct
from pathlib import Path
from tempfile import NamedTemporaryFile

from PIL import Image

from . import gameplay
from .catalog import FRAME_BASE, FRAME_SIZE, ROOT, digest, sources, voice_span
from .graphics import character_ids, colors, decode, encode4, paint

LIBRARY = ROOT/'.local/assets'
MODS = ROOT/'.local/mods'
OVERRIDES = MODS/'overrides'
ACTIVE = MODS/'active.rnrpack'
LIMIT = 2*1024*1024


def atomic(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=path.parent, delete=False) as f:
        temp = Path(f.name)
        f.write(data)
    try:
        temp.replace(path)
    finally:
        temp.unlink(missing_ok=True)


def safe(root, relative):
    target = (root/relative).resolve()
    if not target.is_relative_to(root.resolve()) or target == root.resolve():
        raise ValueError('Asset path outside library')
    return target


def sprite(path, size, original, palette, free):
    """Preserve original indices where possible, including duplicate colors and invisible slots."""
    with Image.open(path, formats=['PNG']) as im:
        if im.size != (size,size) or getattr(im, 'is_animated', False):
            raise ValueError(f'Expected a single {size} × {size} PNG')
        indexed = im.tobytes() if im.mode == 'P' else None
        rgba = im.convert('RGBA').tobytes()
    original_pixels = decode(original,4,size//8,palette).tobytes()
    result = bytearray(size*size)
    used = {0}
    changes = {}
    for i, orig in enumerate(original_pixels):
        r,g,b,a = rgba[i*4:i*4+4]
        if not a:
            continue
        if a != 255:
            raise ValueError('Use fully opaque or transparent pixels. Partial alpha is unsupported.')
        rgb = r,g,b
        slot = indexed[i] if indexed else 0
        if slot and slot < 16 and (palette[slot]==rgb or free):
            result[i] = slot
            used.add(slot)
            if free:
                changes[slot] = rgb
        elif orig and palette[orig] == rgb:
            result[i] = orig
            used.add(orig)
        elif rgb in palette[1:]:
            result[i] = palette.index(rgb,1)
            used.add(result[i])
    for i, slot in enumerate(result):
        r,g,b,a = rgba[i*4:i*4+4]
        if not a or slot:
            continue
        if not free:
            raise ValueError('Racing frames must use colors from the exported frame palette.')
        rgb = r,g,b
        if rgb in changes.values():
            slot = next(k for k,v in changes.items() if v==rgb)
        else:
            slot = next((s for s in range(1,16) if s not in used),None)
            if slot is None:
                raise ValueError('Portraits support 15 opaque colors plus transparency.')
            changes[slot] = rgb
            used.add(slot)
        result[i] = slot
    pal = list(palette)
    for n,c in changes.items():
        pal[n] = c
    # Indexed exports that mix reserved and arbitrary PNG slots may collide.
    if any(rgba[4*i+3] and tuple(rgba[i*4:i*4+3]) != pal[n] for i,n in enumerate(result)):
        raise ValueError('Ambiguous indices. Save a transparent RGBA PNG and retry.')
    return encode4(result,size,size), pal


def convert(rom, resources, item, path):
    if not path.is_file() or not 0 < path.stat().st_size <= LIMIT:
        raise ValueError('Expected a replacement up to 2 MiB')
    id = item['id']
    if id == gameplay.ITEM['id']:
        values,drivers = gameplay.unpack_settings(gameplay.parse(path.read_bytes()))
        data = gameplay.encode(values)
        if data != gameplay.encode(gameplay.defaults(rom)):
            yield 5,1,data
        for index,driver in enumerate(gameplay.encode_drivers(drivers),15):
            yield 6,index,driver
    elif id.startswith('hero-'):
        i = int(id[5:])
        if not 0<=i<15:
            raise ValueError('Unknown character')
        tile, color, _ = character_ids(i)
        old = resources[color]
        img, pal = sprite(path,64,resources[tile],colors(old),True)
        raw = b''.join(struct.pack('<H', (r>>3)|((g>>3)<<5)|((b>>3)<<10)) for r,g,b in pal)
        if img != resources[tile]:
            yield 1,tile,img
        if raw != old:
            yield 1,color,raw
    elif id.startswith('frame-'):
        idx = int(id[6:])
        if not 0<=idx<230:
            raise ValueError('Invalid frame')
        start = FRAME_BASE+idx*FRAME_SIZE
        original = rom[start:start+FRAME_SIZE]
        model = idx//45 if idx<225 else 6
        pal = paint(rom,model,[4,0,2,5,3,0,4][model])
        data,_ = sprite(path,48,original,pal,False)
        if data!=original:
            yield 2,idx,data
    elif id.startswith('voice-'):
        from .audio import encode_voice
        index = int(id[6:],16)
        start,end = voice_span(rom,index)
        data = encode_voice(path,rom[start:end])
        if data!=rom[start:end]:
            yield 3,index,data
    elif id.startswith('track-'):
        from .tracks import encode_track
        index = int(id[6:])
        obj = json.loads(path.read_text(encoding='utf-8-sig'))
        if not isinstance(obj,dict) or not 1<=index<=36:
            raise ValueError('Expected a valid track layout')
        original = resources[0x96+index]
        data = encode_track(obj,original)
        if data!=original:
            yield 4,index,data[0x4d2:0x4d3]
    else:
        raise ValueError('No runtime support for this asset')


def compile_pack(rom, manifest, directory=OVERRIDES, replace=None, resources=None):
    """Validate every file before publishing. A pending change can be tested before saving it."""
    if manifest['cartridge'] != digest(rom):
        raise ValueError('Cartridge mismatch')
    if resources is None:
        resources,_ = sources(rom)
    entries, changed = {}, []
    remaining = {p.relative_to(directory).as_posix() for p in directory.rglob('*')
                 if p.is_file() and not p.name.startswith('.')}
    # Keep the generated library immutable. A virtual settings file also works
    # with libraries extracted before the gameplay editor was installed.
    for item in [*manifest['items'],gameplay.ITEM]:
        if not item.get('editable'):
            continue
        relative = item['path']
        if replace and replace[0] == item['id']:
            remaining.discard(relative)
            file = replace[1]
            if file is None:
                continue
        elif relative in remaining:
            remaining.remove(relative)
            file = safe(directory,relative)
        else:
            continue
        try:
            for kind,idx,data in convert(rom,resources,item,file):
                key = kind,idx
                if key in entries and data != entries[key]:
                    raise ValueError('Rip and Shred share art. Use matching pixel indices for both or restore one.')
                entries[key] = data
                if item['id'] not in changed:
                    changed.append(item['id'])
        except (ValueError, OSError, RecursionError, Image.DecompressionBombError) as err:
            raise ValueError(f"{item['name']} — {err}") from err
    if remaining:
        raise ValueError(f'Unsupported override file: {sorted(remaining)[0]}')
    data = bytearray(struct.pack('<8sI', b'RNRPACK1',len(entries)))
    for (kind,id), payload in sorted(entries.items()):
        data.extend(struct.pack('<III',kind,id,len(payload)))
        data.extend(payload)
    if len(data)>LIMIT:
        raise ValueError('Asset pack exceeds 2 MiB')
    return bytes(data),changed
