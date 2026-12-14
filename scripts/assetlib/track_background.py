"""Expand the scenery under a course from its private bank 92 templates.

Pointers and drawing offsets are byte addresses. Store one 16-bit word per
map position, retaining the placement flags until both layers are complete.
"""
from __future__ import annotations

from .track_foreground import iter_road


STRIDE = 192
SIZE = 115 * STRIDE


def stamp(read, layer: list[int], offset: int, record: int, flip: int = 0) -> None:
    """Draw the inline rows of an effect or decoration ($92:A450/A47E).

    The third word is a flag checked by the placement pass. A direct stamp
    obeys its caller's orientation, even when the destination is occupied.
    """
    width, height = read(record), read(record + 2)
    if (flip not in (0, 2) or offset < 0 or offset & 1 or not 1 <= width <= STRIDE // 2
            or not height or offset + (height - 1) * STRIDE + 2 * width > 2 * len(layer)):
        raise ValueError(f'Invalid map stamp at 92:{record:04X}')
    for y in range(height):
        row = (offset + y * STRIDE) // 2
        src = record + 6 + 2 * y * width
        for x in range(width):
            column = width - 1 - x if flip else x
            layer[row + x] = read(src + 2 * column) | flip


def _column(read, layer, table, origin, elevation, phase, flip, slope):
    # Each phase has five slopes per elevation. Columns grow upwards and
    # can start below the last row. Discard only individual clipped words.
    key = read(0x9238 + 2 * elevation) + 2 * slope
    record = read(read(table + phase) + key)
    count = read(record)
    if count > SIZE // STRIDE or origin & 1:
        raise ValueError(f'Invalid scenery column at 92:{record:04X}')
    if count:
        src = read(record + 2)
        for i in range(count):
            pos = (origin - i * STRIDE) & 0xffff
            if pos < SIZE:
                layer[pos // 2] = read(src + 2 * i) ^ flip


def _bands(read, layer, table, origin, elevation):
    # $92:8F07. Terrain and elevation select a signed displacement followed
    # by (height, width, source) bands. Each band's data starts at its own
    # pointer. A zero height ends the list.
    if not table:
        return
    record = read(table + 2 * elevation)
    pos = (origin + read(record)) & 0xffff
    record += 2
    while pos < SIZE:
        height = read(record)
        if not height:
            break
        width, src = read(record + 2), read(record + 4)
        if pos & 1 or not 1 <= width <= STRIDE // 2:
            raise ValueError(f'Invalid scenery band at 92:{record:04X}')
        for _ in range(height):
            if pos + width * 2 > SIZE:
                raise ValueError('Scenery band exceeds map')
            for x in range(width):
                layer[pos // 2 + x] = read(src + 2 * x)
            src += 2 * width
            pos += STRIDE
            if pos >= SIZE:
                return
        record += 6


def _effects(read, layer, cells):
    # $92:A7D2. Slots refer to positions along a road, before normalization
    # of the original cells for physics and AI. Effect IDs are one-based.
    for index in range(64):
        cell = cells[index * 16:(index + 1) * 16]
        kind, slot, effect = cell[0] & 31, cell[14], cell[15]
        if kind not in (4, 5, 6, 7) or not slot or not 1 <= effect <= 6:
            continue
        record = read(0xA74B + 2 * (effect - 1))
        if record:
            place = (0xA767 if kind & 1 else 0xA757) + 4 * ((slot - 1) & 3)
            origin = read(0x91B8 + 2 * index) - read(0x907E + 2 * cell[6])
            stamp(read, layer, (origin + read(place)) & 0xffff, record, read(place + 2))


def decode_background(read, cells: bytes, terrain: int) -> list[int]:
    """Build the 115 rows at 7F:0000 before the seeded decoration pass."""
    if len(cells) != 1024 or terrain not in range(1, 7):
        raise ValueError('Invalid course cells or terrain')
    table = read(0x9164 + 2 * terrain)
    base = read(0x9174 + 2 * terrain)
    toggle = read(0x91A4 + 2 * terrain)
    layer = [read(0x9194 + 2 * terrain)] * (SIZE // 2)
    if table:
        for index, record, origin, elevation, phase, flip, slope in iter_road(read, cells, terrain):
            if not record:
                _column(read, layer, table, origin + base, elevation, phase, flip, slope)
                continue
            # $92:8EB4 dispatches after the foreground rectangle ends. The
            # next row is the reference point for its background templates.
            kind = cells[16 * index] & 31
            handler = read(0x8EC7 + 2 * kind)
            if handler == 0x8EB8:
                continue
            width, height = read(record + 2), read(record + 4)
            end = origin + read(record) - read(0x907E + 2 * elevation) + STRIDE * height
            if handler == 0x8F07:
                terrain_table = record + 6 + 2 * width * height
                _bands(read, layer, read(terrain_table + 2 * terrain), end, elevation)
            elif handler in (0x8F72, 0x8F86):
                # A crossing continues the lower road as six level columns.
                left = handler == 0x8F86
                pos = end + base - 9 * STRIDE + (20 if left else 0)
                for _ in range(6):
                    _column(read, layer, table, pos, elevation, phase, 2 if left else 0, 2)
                    pos += STRIDE + (-2 if left else 2)
                    phase ^= toggle
            else:
                raise ValueError(f'Unknown background template handler {handler:04X}')
    _effects(read, layer, cells)
    return layer
