"""Private course layouts, demo inputs and terrain reconstructed from the game."""
from __future__ import annotations

import json
import shutil
import struct
import subprocess
from functools import lru_cache
from pathlib import Path
from tempfile import NamedTemporaryFile

from PIL import Image, ImageDraw, ImageFont

from .catalog import ROOT, digest, slug, word, write
from .graphics import PLANETS, colors, decode, indexed, rgbhex
from .track_graphics import decoded_graphics
from .track_maps import decode_map

MAP_BYTES = 114 * 192
# Binary ranges in track-snapshots.mjs. Every word uses little-endian order.
CAPTURE = struct.Struct(f'<5B1024s{MAP_BYTES}s{MAP_BYTES}s5320s6064s600s2400s32768s256s6144s128s32s')


def _snapshots(rom: bytes):
    helper = Path(__file__).with_name('track-snapshots.mjs')
    binaries = [ROOT/'.local/build/rnr.wasm', ROOT/'web/build/rnr.js']
    if not all(p.is_file() for p in binaries):
        return {}
    sources = [helper, *binaries, ROOT/'web/library.js', ROOT/'scripts/race-views-reference.mjs',
               ROOT/'scripts/race-hud-reference.mjs']
    key = digest((''.join(digest(p.read_bytes()) for p in sources) + digest(rom)).encode())
    cache = ROOT/'.cache'/('terrain-' + key + '.bin')
    data = b''
    if cache.is_file() and cache.stat().st_size == 64 + 36*CAPTURE.size:
        content = cache.read_bytes()
        if digest(content[64:]).encode() == content[:64]:
            data = content[64:]
    if not data:
        node = shutil.which('node')
        if not node:
            return {}
        print('Capturing the starting grid for 36 tracks with the private game module...', flush=True)
        data = subprocess.check_output([node, helper, digest(rom)], cwd=ROOT, timeout=1200)
        if len(data) != 36*CAPTURE.size:
            raise ValueError('Incomplete terrain capture')
        cache.parent.mkdir(exist_ok=True)
        with NamedTemporaryFile(dir=cache.parent, delete=False) as f:
            f.write(digest(data).encode() + data)
        Path(f.name).replace(cache)
    grids = {entry[0]: entry[1:] for entry in CAPTURE.iter_unpack(data)}
    if set(grids) != set(range(1, 37)):
        raise ValueError('Expected one native capture for each track')
    return grids


def _layout(data: bytes) -> dict:
    """$81:C51C copies the first 0x4D3 bytes. Retain the unused last byte too."""
    if len(data) != 0x4d4:
        raise ValueError('Unexpected track record length')
    checkpoints = data[0x4c0:0x4d0]
    end = checkpoints.index(255)
    return dict(laps=data[0x4d2], startCell=data[0x4d0], startOffset=data[0x4d1],
                checkpoints=list(checkpoints[:end]), checkpointTail=list(checkpoints[end:]),
                nextCell=[list(data[i:i+8]) for i in range(0x400, 0x440, 8)],
                cells=[dict(index=i//16, x=i//16%8, y=i//128, type=data[i]&31,
                            bytes=list(data[i:i+16])) for i in range(0, 1024, 16)],
                unknown0D75=list(data[0x440:0x480]), unknown1F00=list(data[0x480:0x4c0]),
                trailingByte=data[0x4d3])


def encode_track(layout: dict, original: bytes) -> bytes:
    """Only change laps. Arbitrary cell edits can hang native course expansion."""
    laps = layout.get('laps')
    if type(laps) is not int or not 1 <= laps <= 9:
        raise ValueError('Laps must be an integer from 1 to 9')
    expected = dict(_layout(original), laps=laps)
    if json.dumps(layout, sort_keys=True) != json.dumps(expected, sort_keys=True):
        raise ValueError('This track only supports editing laps')
    return original[:0x4d2] + bytes([laps]) + original[0x4d3:]


def _runtime_cell(raw, planet_effect):
    """$80:C268 runs after map generation and before physics and AI."""
    cell = bytearray(raw)
    if cell[0] in (2, 3):
        cell[0] = 23
    elif cell[0] in (6, 7):
        cell[0] -= 2
        cell[13] += 1
    if cell[15] == 1:
        cell[15] = planet_effect
        cell[13] += 1
    return bytes(cell)


def _elevation(rom, cell):
    # $80:9C91 reads a byte offset or the two profile selectors 16 and 17.
    code = rom[0x1d7c+cell[0]]
    if code in (16, 17):
        return dict(selector=code, axis='u' if code == 16 else '191-v', stride=32,
                    samples=[8*h for h in cell[3:10]])
    return dict(selector=code, height=8*cell[code] if code else 0)


def _trigger(rom, cell):
    # $81:C3B2 uses byte 14 as a 1-based rectangle selector, then dispatches
    # the active effect from byte 15. Each upper bound is exclusive.
    if not cell[14] or cell[0] not in (4, 5):
        return None
    zone = rom[(0xc4fd if cell[0] == 4 else 0xc500)+cell[14]]
    effect = cell[15]
    return dict(slot=cell[14], effect=effect,
                handler=f'81:{word(rom,0xc3f6+2*effect):04X}',
                u=[rom[0xc504+zone],rom[0xc50a+zone]],
                v=[rom[0xc510+zone],rom[0xc516+zone]])


def _respawn(rom, index, cell, next_cell):
    # $80:B730 reads the *word* at +13 before setting the accumulator back to
    # eight bits. Either a nonzero suppression byte or a trigger blocks it.
    if cell[0] not in (4, 5, 8, 9, 10, 11, 21, 22) or word(cell, 13):
        return None
    delta = next_cell-index
    if delta not in (-8,-1,1,8):
        raise ValueError('Invalid respawn direction')
    return dict(x=struct.unpack_from('<h',rom,0x37b0+2*index)[0],
                y=struct.unpack_from('<h',rom,0x3830+2*index)[0],
                heading=rom[0x19c9+((delta+8)//2)])


def _logic(rom, layout, planet, runtime=None):
    cells = []
    checkpoints = layout['checkpoints']
    for raw in layout['cells']:
        i = raw['index']
        cell = _runtime_cell(raw['bytes'], rom[0x431a+planet])
        if runtime is not None and runtime[i*16:i*16+16] != cell:
            raise ValueError(f'Native and calculated cell {i} differ')
        typ = cell[0]
        target = layout['nextCell'][i//8][i%8]
        route = 'continue straight' if typ == 20 else 'none' if target == 255 else 'next cell'
        cells.append(dict(index=i, x=i%8, y=i//8, originalType=raw['type'], runtimeType=typ,
            runtimeBytes=list(cell), ai=route, nextCell=None if target == 255 else target,
            checkpoint=checkpoints.index(i)+1 if i in checkpoints else None,
            collisionHandler=f'80:{word(rom,0x2484+2*typ):04X}',
            elevation=_elevation(rom,cell), trigger=_trigger(rom,cell),
            respawn=_respawn(rom,i,cell,target),
            unknown0D75=layout['unknown0D75'][i], unknown1F00=layout['unknown1F00'][i]))
    start = cells[layout['startCell']]
    finish = dict(u=[79,135]) if start['runtimeType']==21 else dict(v=[41,97])
    return dict(startCell=start['index'], startOffset=layout['startOffset'], checkpoints=checkpoints,
        finishWindow=finish, verifiedAgainstSnapshot=runtime is not None, cells=cells,
        notes=dict(
            coordinates='Cell index = 8*y+x. Local u and v range from 0 to 191. Ranges exclude the upper bound.',
            ai='The AI table stores local targets, which may include gaps or alternate branches. Type 20 uses twice the current cell minus the previous cell.',
            checkpoints='The game checks the next checkpoint and can also credit the following one. It checks the finish window after checkpoint progress reaches 15.',
            collision='collision.png shows the cell response before velocity or height checks. Black means no road, gray means no response, amber means deflection and red means recovery.',
            elevation='Samples are ground heights at 32-unit intervals, scaled by eight from record bytes 3 through 9. Heights between samples use integer shifts.',
            trigger='Effect tests require a live, grounded car. Slots reference local rectangles. Effect names are unresolved.',
            respawn='Eligible cells can update the recovery target on the ground. Coordinates are signed world units. Heading is the 32-direction lookup for this cell.',
            unknown='See layout.json for every raw record. The uses of bytes 1, 2, 10 through 12, tables 0D75 and 1F00 and the trailing byte remain unresolved.'),
        sources=dict(cells='80:C268', ai='80:B65D', checkpoints='80:B767', finish='80:B605',
            collision='80:A484', elevation='80:9C91', trigger='81:C3B2',
            respawn='80:B70C', recovery='80:E4D4', heading='80:99B6'))


@lru_cache(maxsize=24)
def _collision(typ):
    """Local response for the types observed in the US game. Preserve the
    16-bit sum in $80:AB4B and the asymmetric thresholds of opposite bends."""
    def response(u, v):
        if typ == 23:
            return 0
        if typ in (4, 21):  # $80:A632
            return 1 if 20 <= v < 154 else 2
        if typ in (5, 22):  # $80:A668
            return 1 if 20 <= u < 154 else 2
        if typ in (8,9,10,11):  # $80:A877, A931, A9EB, AA9B
            x = 191-u if typ in (9,10) else u
            y = 191-v if typ in (8,10) else v
            distance = (x*x + y*y) & 65535
            if typ in (8,9) and distance >= 0x7900:
                return 3
            low, high = (0x400,0x74e9) if typ == 10 else (0x169,0x5ca4)
            return 1 if low <= distance < high else 2
        if typ == 12:  # $80:A69E
            return 1 if v >= 20 and (v < 160 or 8 <= u < 160) else 2
        if typ == 13:  # $80:A6F8
            return 1 if u < 160 and (u >= 20 or 20 <= v < 176) else 2
        if typ == 14:  # $80:A751
            return 1 if u >= 20 and (u < 160 or 8 <= v < 160) else 2
        if typ == 20:  # $80:A804
            return 1 if (20 <= v < 176 if u < 20 else u < 160 or 8 <= v < 160) else 2
        raise ValueError(f'Unknown runtime cell type {typ}')

    values = bytes(response(u,v) for v in range(192) for u in range(192))
    return Image.frombytes('L', (192,192), values)


def _diagrams(dest, logic):
    # Use a top-down 8x8 grid so a road crossing does not imply a connected
    # path between branches. The numbered points show checkpoint order.
    mask = Image.new('L', (1536,1536))
    route = Image.new('RGB', (768,768), '#11151e')
    draw = ImageDraw.Draw(route)
    font = ImageFont.load_default(size=20)
    for cell in logic['cells']:
        x, y = cell['x'], cell['y']
        mask.paste(_collision(cell['runtimeType']), (x*192, y*192))
        cx, cy = x*96+48, y*96+48
        if cell['nextCell'] is not None:
            draw.rounded_rectangle((cx-45,cy-45,cx+45,cy+45),radius=8,fill='#283447')
            dx, dy = cell['nextCell']%8-x, cell['nextCell']//8-y
            if cell['runtimeType'] == 20:
                draw.text((cx,cy),'+',anchor='mm',fill='white',font=font)
            else:
                draw.polygon([(cx+dx*40,cy+dy*40),(cx+dx*28+dy*8,cy+dy*28+dx*8),
                              (cx+dx*28-dy*8,cy+dy*28-dx*8)],fill='#79ebf4')
        if cell['checkpoint'] or cell['index']==logic['startCell']:
            start = cell['index']==logic['startCell']
            draw.ellipse((cx-20,cy-20,cx+20,cy+20),fill='#66f19f' if start else '#ffd168')
            draw.text((cx,cy),'S' if start else str(cell['checkpoint']),anchor='mm',fill='#151924',font=font)
    indexed(mask.tobytes(), *mask.size, [(0,0,0),(161,174,187),(255,178,57),(236,68,60)],
            alpha=False).save(dest/'collision.png')
    route.save(dest/'route.png')


def _demo(rom: bytes, data: bytes, planet: int) -> dict:
    # $92:F084 selects a layout independently of the championship schedule.
    # $92:F1FF and $80:B06F play three streams of held bits and tick counts.
    track = rom[0x9708b + planet*14]
    offsets = list(struct.unpack_from('<4H', data))
    streams = []
    for start, end in zip(offsets[:3], [*offsets[1:3], len(data)]):
        runs = list(struct.iter_unpack('<HH', data[start:end]))
        if not runs or runs[-1] != (0, 65535):
            raise ValueError('Invalid demo controller terminator')
        streams.append(dict(offset=start, ticks=sum(n for _, n in runs[:-1]),
                            runs=[dict(mask=mask, duration=n) for mask, n in runs]))
    return dict(terrain=PLANETS[planet], track=track, offsets=offsets,
                terminator=[0, 65535], controllers=streams)


def _tile_reader(data: bytes, planes: int):
    """SNES tile attribute word to an 8x8 image of color indices, zero transparent."""
    sheet = decode(data, planes, 16, alpha=False)
    # Work with the raw indices rather than the grayscale inspection palette.
    sheet = Image.frombytes('L', sheet.size, sheet.tobytes())

    @lru_cache(maxsize=4096)
    def tile(cell):
        index = cell & 1023
        if index >= len(data)//(8*planes):
            raise ValueError(f'Terrain tile {index} is outside the capture')
        x, y = (index % 16)*8, (index//16)*8
        image = sheet.crop((x, y, x+8, y+8))
        base = ((cell >> 10) & 7) << planes
        if base:
            image = image.point([0] + [min(i+base, 255) for i in range(1, 256)])
        if cell & 0x4000:
            image = image.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
        if cell & 0x8000:
            image = image.transpose(Image.Transpose.FLIP_TOP_BOTTOM)
        return image

    return tile


def _minimap(dest, tiles, grid, pal):
    tile = _tile_reader(tiles, 2)
    image = Image.new('L', (64, 64))
    for i, (cell,) in enumerate(struct.iter_unpack('<H', grid)):
        if cell & 1023:
            image.paste(tile(cell), (i%8*8, i//8*8))
    indexed(image.tobytes(), 64, 64, pal).save(dest/'minimap.png')


def _objects(words):
    """Identify the two-tile effects checked by $80:F7F0 and $80:DED8."""
    effects = ('slip','damage','cash','equipment refill','repair')
    for i, (value,) in enumerate(struct.iter_unpack('<H', words)):
        tile = value & 1023
        if value & 0x2000 and tile >= 1014 and not tile & 1:
            if i%384 == 383 or word(words,2*i+2) & 0x23ff != 0x2000+tile+1:
                raise ValueError('Incomplete terrain object')
            yield dict(tileX=i%384, tileY=i//384, tiles=[tile,tile+1], effect=effects[(tile-1014)//2])


def render_layers(rows, groups, tiles, palette, back, front, extra_rows, extra_groups, tile_count):
    """Resolve two strip planes using only decoded data, including pickup clones."""
    if len(back) != MAP_BYTES or len(front) != MAP_BYTES:
        raise ValueError('Incomplete terrain reference planes')
    pal = colors(palette)
    tile = _tile_reader(tiles, 4)

    @lru_cache(maxsize=4096)
    def strip(ref):
        # $80:F7F0. A map entry points into a row-index table, then to
        # four consecutive tile words. References >= $2800 are live copies.
        if ref >= 0x2800:
            start, table, data = 0x2800, extra_rows, extra_groups
        else:
            start, table, data = 0, rows, groups
        if ref & 1 or ref-start+2 > len(table):
            raise ValueError('Invalid terrain reference')
        i = word(table, ref-start) - start
        if i < 0 or i % 8 or i+8 > len(data):
            raise ValueError('Invalid terrain strip')
        cells = struct.unpack_from('<4H', data, i)
        if any(tile_count <= (v & 1023) < 1014 for v in cells):
            raise ValueError('Unidentified tile in terrain strip')
        return cells

    @lru_cache(maxsize=4096)
    def mix(bg, fg):
        # Back layer priority 5/8, front layer 6/9. Index zero in either
        # layer leaves what was drawn underneath visible.
        if bg & 0x2000 and not fg & 0x2000:
            bg, fg = fg, bg
        return bytes(b or a for a,b in zip(tile(bg).tobytes(), tile(fg).tobytes()))

    @lru_cache(maxsize=4096)
    def section(a, b):
        result = [Image.new('L', (32, 8)) for _ in range(3)]
        for col, (bg,fg) in enumerate(zip(strip(a), strip(b))):
            result[0].paste(Image.frombytes('L', (8,8), mix(bg, fg)), (col*8, 0))
            result[1].paste(tile(bg), (col*8, 0))
            result[2].paste(tile(fg), (col*8, 0))
        return result

    layers = [Image.new('L', (3072, 912)) for _ in range(3)]
    for i, ((a,), (b,)) in enumerate(zip(struct.iter_unpack('<H', back), struct.iter_unpack('<H', front))):
        for canvas, block in zip(layers,section(a,b)):
            canvas.paste(block, (i%96*32, i//96*8))
    image = indexed(layers[0].tobytes(), *layers[0].size, pal, alpha=False)
    return image, layers[1], layers[2], strip


def _terrain(dest, rom, resources, track, planet, tile_resource, logic, reference=None):
    grid = decode_map(rom, resources, track, planet)
    back, front = grid.back, grid.front
    extra_rows, extra_groups = grid.extra_rows, grid.extra_groups
    rows, groups, tiles, palette, hud, mini = decoded_graphics(rom, resources, track, planet)
    tile_count = len(resources[tile_resource])//32
    cells = b''.join(bytes(c['runtimeBytes']) for c in logic['cells'])
    pal = colors(palette)
    _minimap(dest, hud, mini, pal)
    image, ground, road, strip = render_layers(rows, groups, tiles, palette, back, front,
                                               extra_rows, extra_groups, tile_count)
    check = image.crop((1408,344,1664,568)).convert('RGBA')
    if reference is not None:
        layout = resources[0x96+track]
        if (reference[:5] != (planet, layout[0x4d2], layout[0x4d0], layout[0x4d1], cells)
                or reference[5:8] != (back, front, rows) or not reference[8].startswith(groups)
                or reference[9] != extra_rows or not reference[10].startswith(extra_groups)
                or not reference[11].startswith(resources[tile_resource])
                or reference[11][0x7ec0:] != resources[0x78] or reference[12:15] != (palette, hud, mini)
                or digest(check.tobytes()) != reference[15].hex()):
            raise ValueError(f'Track {track} differs from the game renderer')
    image.save(dest/'map.png')
    for name, layer in zip(('terrain.png','foreground.png'), (ground, road)):
        indexed(layer.tobytes(), *layer.size, pal).save(dest/name)
    # Keep the two live reference planes and the resolved tile words. Each
    # resolved layer can be rendered without any snapshot or lookup tables.
    for label, raw in [('back', back), ('front', front)]:
        (dest/(label+'.refs')).write_bytes(raw)
        words = b''.join(struct.pack('<4H', *strip(v)) for v, in struct.iter_unpack('<H', raw))
        (dest/(label+'.tiles')).write_bytes(words)
        if label == 'back':
            objects = list(_objects(words))
    (dest/'runtime-cells.bin').write_bytes(cells)
    (dest/'runtime-palette.bin').write_bytes(palette)
    write(dest/'map.json', dict(width=3072, height=912, tileSize=8, columns=384, rows=114,
        palette='runtime-palette.bin', paletteFormat='128 BGR555 colors, little-endian',
        planes=['back.tiles', 'front.tiles'], format='Little-endian SNES BG tile words, row-major',
        layerImages=['terrain.png','foreground.png'], objectSource='80:DED8',
        objectNote='Tile coordinates are from the starting grid, before cars move. Dynamic sprites are excluded.',
        initialObjects=objects,
        tileSources=[dict(resourceId=tile_resource, first=0, count=tile_count),
                     dict(resourceId=0x78, first=1014, count=10)],
        priorities=dict(back=[5,8], front=[6,9]), liveReferences=['back.refs','front.refs'],
        referenceColumns=96, referenceRows=114, referenceWidth=32,
        cells='runtime-cells.bin', browserFrameSha256=digest(check.tobytes()),
        browserFrameRect=[1408,344,256,224]))
    return ['map.json','minimap.png','terrain.png','foreground.png','back.refs','front.refs','back.tiles','front.tiles',
            'runtime-cells.bin','runtime-palette.bin']


def _planet(dest, group, decals):
    """The renderable unit in the planet tile dictionary is a 32x8 strip."""
    _, groups, tiles, palette = group
    pal = colors(palette)
    write(dest/'palette.json', rgbhex(pal))
    indexed(range(128), 16, 8, pal, alpha=False).resize((256,128), Image.Resampling.NEAREST).save(dest/'palette.png')
    decode(tiles, 4, 32, alpha=False).save(dest/'indices.png')
    decode(decals, 4, 10, pal[:16]).save(dest/'decals.png')
    tile = _tile_reader(tiles, 4)
    count = len(groups)//8
    image = Image.new('L', (512, ((count+15)//16)*8))
    for i, (cell,) in enumerate(struct.iter_unpack('<H', groups)):
        image.paste(tile(cell), (i%64*8, i//64*8))
    indexed(image.tobytes(), *image.size, pal, alpha=False).save(dest/'terrain.png')


def extract(rom: bytes, out: Path, add, resources: dict[int, bytes]) -> None:
    grids = _snapshots(rom)
    if not grids:
        print('Decoding terrain offline without the optional browser comparison.', flush=True)
    for planet, name in enumerate(PLANETS):
        base = rom[0x2a4+planet]
        schedule = list(rom[0x2aa+base:0x2aa+base+rom[0x29e+planet]])
        tracks = list(dict.fromkeys(schedule))
        ids = [word(rom, addr+2*planet) for addr in (0x4332,0x4326,0x434a,0x433e)]
        group = [resources[i] for i in ids]
        path = 'planets/'+slug(name)
        dest = out/path
        dest.mkdir(parents=True, exist_ok=True)
        planet_id, demo_id = f'planet-{planet}', f'demo-{planet}'
        source = dict(zip(('rowLookup','tileGroups','tiles','palette'), ids))
        source['decals'] = 0x78
        details = dict(planet=planet, name=name, schedule=schedule, tracks=tracks,
                       terrainId=rom[0x4320+planet], strips=len(group[1])//8, tiles=len(group[2])//32)
        write(dest/'planet.json', dict(**details, resources=source))
        _planet(dest, group, resources[0x78])
        add(planet_id, 'planets', name, path+'/planet.json', preview=path+'/terrain.png',
            details=details, source=source, editable=False, palette=rgbhex(colors(group[3])),
            attachments=[path+'/'+f for f in ('palette.png','palette.json','indices.png','decals.png')],
            related=[f'track-{t:02}' for t in tracks]+[demo_id,f'hero-{planet+7}']+[f'resource-{i:02x}' for i in source.values()])
        rid = 0x91+planet
        demo = _demo(rom, resources[rid], planet)
        write(dest/'demo.json', demo)
        add(demo_id, 'demos', name+' demo inputs', path+'/demo.json', editable=False,
            details=dict(planet=planet, track=demo['track'], resourceId=rid,
                         ticks=[stream['ticks'] for stream in demo['controllers']]),
            source=dict(resourceId=rid), related=[planet_id, f"track-{demo['track']:02}",f'resource-{rid:02x}'])
        for number, track in enumerate(tracks, 1):
            rid = 0x96+track
            data = resources[rid]
            layout = _layout(data)
            if encode_track(layout, data) != data:
                raise ValueError('Track data failed to round-trip')
            path = f'tracks/{track:02}'
            dest = out/path
            dest.mkdir(parents=True, exist_ok=True)
            write(dest/'layout.json', layout)
            logic = _logic(rom, layout, planet, grids[track][4] if grids else None)
            write(dest/'logic.json', logic)
            _diagrams(dest, logic)
            info = dict(track=track, resourceId=rid, planet=planet, laps=layout['laps'],
                        races=[i+1 for i,n in enumerate(schedule) if n==track],
                        checkpoints=len(layout['checkpoints']), startCell=layout['startCell'],
                        respawnCells=sum(cell['respawn'] is not None for cell in logic['cells']),
                        triggerZones=sum(cell['trigger'] is not None for cell in logic['cells']),
                        note='Only laps can be changed, from 1 to 9. Cell numbers start at 0 in an 8 × 8 grid.')
            files = ['logic.json','route.png','collision.png']
            files.extend(_terrain(dest, rom, resources, track, planet, ids[2], logic, grids.get(track)))
            preview = dict(preview=path+'/map.png', width=3072, height=912)
            add(f'track-{track:02}', 'tracks', f'{name} · Track {number}', path+'/layout.json',
                editable=True, details=info, source=dict(resourceId=rid),
                related=[planet_id,f'resource-{rid:02x}'], attachments=[path+'/'+f for f in files], **preview)
