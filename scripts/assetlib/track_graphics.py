"""Decode starting-grid graphics and place pickups without a running engine.

The independent inputs are the cartridge, private unpacked resources, the two
expanded strip maps and the race RNG state. Only verify_graphics reads a capture.
"""
from __future__ import annotations

import hashlib
import struct

from .catalog import digest, word
from .track_scenery import RandomStream

_CLONE = 0x2800
_CAPACITY = 300
_DECALS = 1014
_STRIP = struct.Struct('<4H')


def _strip(rows, groups, ref):
    """A reference is a byte offset in the first of two indirection tables."""
    if ref & 1 or not 0 <= ref <= len(rows)-2:
        raise ValueError(f'Invalid row reference {ref:#x}')
    pos = word(rows, ref)
    if pos % 8 or pos+8 > len(groups):
        raise ValueError(f'Invalid strip reference {pos:#x}')
    return groups[pos:pos+8]


def _dictionary(rom, resources, planet):
    # $80:C201 loads the two tables separately. They are not guaranteed to
    # have adjacent resource numbers.
    if not 0 <= planet < 6:
        raise ValueError('Invalid planet')
    return tuple(resources[word(rom, base+2*planet)] for base in (0x4332, 0x4326))


def place_pickups(rom, resources, track, planet, back, front, seed, *, difficulty=2):
    """Return background references, allocated row index and live strip copies.

    $80:DCBF picks a row of five counts. The selection is for the campaign,
    without the versus override or attract-mode suppression. $80:894D initializes
    every row pointer even if only a handful of actual strips are allocated.
    """
    from .tracks import MAP_BYTES

    if len(back) != MAP_BYTES or len(front) != MAP_BYTES:
        raise ValueError('Expected two complete grid layers')
    if not 0 <= difficulty < 3 or len(seed) != 10 or seed[0] != track:
        raise ValueError('Invalid pickup difficulty or starting seed')
    rows, groups = _dictionary(rom, resources, planet)
    rng = RandomStream(seed)
    indices = bytearray(back)
    extra = bytearray()
    pointers = struct.pack(f'<{_CAPACITY}H', *(_CLONE + 8*n for n in range(_CAPACITY)))

    def clone_offset(ref):
        index = ref-_CLONE
        if index & 1 or not 0 <= index < len(extra)//4:
            raise ValueError('Unallocated pickup strip')
        return word(pointers, index)-_CLONE

    def eligible(x, y):
        # $80:F7F0 and E328. A raised background (including an existing
        # pickup) masks the road. Row 114 is outside the rendered road.
        if x >= 384 or y >= 114:
            return False
        pos = y*192 + 2*(x//4)
        ref = word(indices, pos)
        offset = 2*(x % 4)
        if ref >= _CLONE:
            tile = word(extra, clone_offset(ref)+offset)
        else:
            tile = word(_strip(rows, groups, ref), offset)
        if tile & 0x2000:
            return False
        road = _strip(rows, groups, word(front, pos))
        return word(road, offset) & 0x3c00 == 0x400

    def place(x, y, tile):
        pos = y*192 + 2*(x//4)
        ref = word(indices, pos)
        if ref < _CLONE:
            if len(extra) >= _CAPACITY*8:
                raise ValueError('Ran out of pickup strips')
            # $80:E2BA is copy-on-write. Reuse a previous clone on this strip.
            new_ref = _CLONE + len(extra)//4
            extra.extend(_strip(rows, groups, ref))
            struct.pack_into('<H', indices, pos, new_ref)
            ref = new_ref
        target = clone_offset(ref) + 2*(x % 4)
        struct.pack_into('<H', extra, target, tile)

    selector = rom[0x5cfe + 8*difficulty + planet]
    counts = 0x5d1b + rom[0x5d1b + selector]
    for kind in range(5):
        pair = 0x638f + rom[0x5d16 + kind]
        for _ in range(rom[counts+kind]):
            for _attempt in range(16384):
                x = rng.choose(511, 0, 384)
                y = rng.choose(127, 0, 115)
                if eligible(x, y) and eligible(x+1, y):
                    # At a strip boundary the game allocates the right side
                    # first. Reversing these would change references and saves.
                    place(x+1, y, word(rom, pair+2))
                    place(x, y, word(rom, pair))
                    break
            else:
                raise ValueError(f'No valid pair of road tiles on track {track}')
    return bytes(indices), pointers, bytes(extra)


def grid_palette(rom, raw_palette, planet, updates=10):
    """CGRAM at the stable grid. $81:C595 runs ten times before this capture."""
    if len(raw_palette) != 256 or not 0 <= planet < 6 or updates < 0:
        raise ValueError('Invalid palette or animation parameters')
    palette = bytearray(raw_palette)
    palette[:2] = b'\0\0'  # $80:C239 forces the backdrop to black.
    for slot in rom[0x214c+4*planet:0x2150+4*planet]:
        if slot >= 128:
            break
        if slot >= 7:
            raise ValueError('Invalid palette cycle')
        start = word(rom, 0xc61a+2*slot)
        end = word(rom, 0xc628+2*slot) + 2
        if (start | end) & 1 or not start < end <= len(palette):
            raise ValueError('Invalid cycle color span')
        delay = rom[0xc63d+slot]
        # The first update triggers immediately, then counts down the delay.
        count = (updates + delay) // (delay+1)
        split = (2*count if rom[0xc636+slot] & 128 else -2*count) % (end-start)
        part = palette[start:end]
        palette[start:end] = part[split:] + part[:split]
    return bytes(palette)


def _snow_frames(rom):
    """$92:F4DA reads counted pairs of word VRAM addresses and tile attributes."""
    pos = 0x9755c
    frames = []
    while pos < 0x97ad0:
        count = word(rom, pos)
        pos += 2
        if not count or pos + 4*count > 0x97ad0:
            raise ValueError('Invalid minimap animation record')
        frames.append(list(struct.iter_unpack('<HH', rom[pos:pos+4*count])))
        pos += 4*count
    if word(rom, pos) != 0xffff or len(frames) != 20:
        raise ValueError('Incomplete minimap animation')
    return frames


def _minimap(rom, layout, planet, frame=15):
    # $80:CCFD reads the original types before $80:C268 normalizes ramps.
    cells = layout[:1024:16]
    if len(cells) != 64 or any(not 2 <= typ <= 23 for typ in cells):
        raise ValueError('Invalid minimap cell')
    grid = bytearray().join(rom[0x4d12+2*t:0x4d14+2*t] for t in cells)
    if planet == 4:
        # $92:F4DA erases its previous snow overlay and draws the next on
        # blank HUD cells only. The captured grid is on animation frame 15.
        for address, tile in _snow_frames(rom)[frame]:
            y, x = divmod(address-0x3c21, 32)
            if 0 <= y < 8 and x < 8:
                i = 2*(y*8+x)
                if word(grid, i) == 0x2000:
                    struct.pack_into('<H', grid, i, tile)
    return bytes(grid)


def decoded_graphics(rom, resources, track, planet):
    """Return the two dictionaries, terrain atlas, palette, HUD atlas and minimap.

    The unused VRAM gap between the last terrain pattern and the decals may
    contain unrelated bytes from earlier screens. Leave these slots blank.
    """
    rows, groups = _dictionary(rom, resources, planet)
    terrain = resources[word(rom, 0x434a+2*planet)]
    decals = resources[0x78]
    if len(terrain) % 32 or len(terrain) > _DECALS*32 or len(decals) != 320:
        raise ValueError('Invalid terrain or decal atlas')
    atlas = terrain.ljust(_DECALS*32, b'\0') + decals
    palette = grid_palette(rom, resources[word(rom, 0x433e+2*planet)], planet)
    hud = resources[0x30] + resources[0x79] + resources[0x80]
    mini = _minimap(rom, resources[0x96+track], planet)
    return rows, groups, atlas, palette, hud, mini


def _window_hash(image):
    """Match the WebAssembly 256x224 raster order and crop the last windows."""
    value = hashlib.sha256()
    for y in range(0, image.height, 224):
        for x in range(0, image.width, 256):
            value.update(image.crop((x,y,x+256,min(y+224,image.height))).tobytes())
    return value.digest()


def verify_graphics(rom, resources, track, capture, back, front, extra_rows,
                    extra_groups, full_map_digest):
    """Use native data only for assertions. Never sample native pixel inputs."""
    from .tracks import _objects, render_layers

    (planet, _, _, _, _, back_ref, front_ref, rows_ref, groups_ref, live_ref,
     clones_ref, tiles_ref, palette_ref, hud_ref, mini_ref, screen_hash) = capture
    rows, groups, atlas, palette, hud, mini = decoded_graphics(rom, resources, track, planet)
    size = len(resources[word(rom, 0x434a+2*planet)])
    for name, actual, expected in (
            ('background', back, back_ref), ('foreground', front, front_ref),
            ('row dictionary', rows, rows_ref), ('strip dictionary', groups, groups_ref[:len(groups)]),
            ('live row index', extra_rows, live_ref), ('live strips', extra_groups, clones_ref[:len(extra_groups)]),
            ('terrain patterns', atlas[:size], tiles_ref[:size]), ('decals', atlas[-320:], tiles_ref[-320:]),
            ('CGRAM', palette, palette_ref), ('HUD patterns', hud, hud_ref), ('minimap', mini, mini_ref)):
        if actual != expected:
            i = next((i for i,(a,b) in enumerate(zip(actual,expected)) if a != b), min(len(actual),len(expected)))
            raise ValueError(f'Track {track} {name} differs at byte {i:#x}')
    combined, _, _, strip = render_layers(rows, groups, atlas, palette, back, front,
                                          extra_rows, extra_groups, size//32)
    words = [b''.join(_STRIP.pack(*strip(ref)) for ref, in struct.iter_unpack('<H', layer))
             for layer in (back, front)]
    objects = list(_objects(words[0]))
    image = combined.convert('RGBA')
    center = digest(image.crop((1408,344,1664,568)).tobytes())
    if center != screen_hash.hex():
        raise ValueError(f'Track {track} center camera differs')
    if _window_hash(image) != full_map_digest:
        raise ValueError(f'Track {track} full terrain pixels differ')
    return dict(terrainPatterns=size//32, decalPatterns=10, paletteColors=len(palette)//2,
                minimapCells=len(mini)//2, pickupStrips=len(extra_groups)//8, objects=len(objects),
                backgroundTilesSha256=digest(words[0]), foregroundTilesSha256=digest(words[1]),
                centerSha256=center, fullMapWindowsSha256=full_map_digest.hex(),
                pixels=image.width*image.height)
