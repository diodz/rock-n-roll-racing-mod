"""Build the road plane from the unmodified course cells and bank 92 records.

The two planes share a projection and traversal. Source pointers and map
origins are byte offsets. Each in-memory map holds 96 words per row and
includes the final scratch row used during scenery placement.
"""
from __future__ import annotations

from typing import NamedTuple


_COLS = 96
_STRIDE = 2 * _COLS
_WORDS = 115 * _COLS


class RoadPart(NamedTuple):
    index: int
    record: int  # rectangle pointer, or 0 for a sloped strip
    origin: int  # before shape displacement and elevation
    elevation: int
    phase: int
    flip: int
    slope: int   # height change biased by two


# $92:8BCB dispatch. The start and jump cells use a straight road first,
# then stamp an additional rectangle. The crossing uses a separate height.
_SHAPES = {
    6: 0xa08c, 7: 0xa13c, 8: 0x9242, 9: 0x9348, 10: 0x944e, 11: 0x9582,
    12: 0x991e, 13: 0x968a, 14: 0x9a68, 15: 0x97d4, 16: 0x9a68,
    17: 0x991e, 18: 0x97d4, 19: 0x968a, 20: 0x9bb2, 21: 0x9ffc, 22: 0xa044,
}


def iter_road(read, cells: bytes, terrain: int):
    """Yield the shared first pass, one diagonal strip or rectangle at a time."""
    if len(cells) != 1024 or terrain not in range(1, 7):
        raise ValueError('Invalid course cells or terrain')
    alternate = read(0x91a4 + 2*terrain)
    if alternate not in (0, 2):
        raise ValueError('Invalid road phase')
    for i in range(64):
        cell = cells[16*i:16*i+16]
        kind = cell[0] & 31
        origin = read(0x91b8 + 2*i)
        phase = 0
        if kind in (4, 5, 6, 7, 21, 22):
            reverse = kind in (5, 7, 22)
            heights = cell[3:10]
            if reverse:
                heights = heights[::-1]
            # Start one row down and walk one column per row. Each step
            # stamps a six-word diagonal across the road in the other axis.
            offset = origin + _STRIDE + (18 if reverse else -2)
            for j in range(5 if kind in (6, 7) else 6):
                previous, height = heights[j:j+2]
                slope = height - previous + 2
                if slope not in range(5) or max(height, previous) > 4:
                    raise ValueError(f'Invalid road slope at cell {i}')
                yield RoadPart(i, 0, offset, height, phase, 2 if reverse else 0, slope)
                phase ^= alternate
                offset += _STRIDE + (-2 if reverse else 2)
        if kind in _SHAPES:
            height = cell[5 if kind == 20 else 3]
            if height > 4:
                raise ValueError(f'Invalid road elevation at cell {i}')
            yield RoadPart(i, _SHAPES[kind], origin, height, phase, 0, 0)


def _stamp(read, front, record, origin, width, height, step=2, flip=0):
    """Apply the transparent, replace and additive modes of $92:8DCC/8DDF."""
    if not 0 < width <= _COLS or not 0 <= height <= 115:
        raise ValueError('Invalid road rectangle dimensions')
    for row in range(height):
        for col in range(width):
            value = read(record)
            record += 2
            if not value:
                continue
            offset = origin + row*_STRIDE + col*step
            if offset & 1 or not 0 <= offset < 2*len(front):
                raise ValueError('Road template outside the map')
            pos = offset // 2
            if value & 0x8000:
                front[pos] = (front[pos] + (value & 0x7fff)) & 0xffff
            else:
                front[pos] = value ^ flip


def _signed(word):
    return word - 0x10000 if word & 0x8000 else word


def decode_foreground(read, cells: bytes, terrain: int) -> list[int]:
    """Expand road templates before the common marker and scenery passes."""
    if terrain not in range(1, 7):
        raise ValueError('Invalid terrain')
    front = [read(0x9184 + 2*terrain)] * _WORDS
    for part in iter_road(read, cells, terrain):
        ptr = part.record
        if ptr:
            offset = part.origin + _signed(read(ptr)) - read(0x907e + 2*part.elevation)
            _stamp(read, front, ptr+6, offset, read(ptr+2), read(ptr+4))
        else:
            slopes = read(0x91b4 + part.phase)
            ptr = read(slopes + 2*part.slope)
            # Background columns use the ending height, roads use the start.
            start = part.elevation - part.slope + 2
            offset = part.origin - read(0x907e + 2*start)
            step = -_STRIDE + (-2 if part.flip else 2)
            _stamp(read, front, ptr+2, offset, 6, read(ptr), step, part.flip)

    # $92:8C0B. Small foreground details are stamped after all roads so
    # adjacent cells cannot paint over them. Crossings need both sides.
    for i in range(64):
        cell = cells[16*i:16*i+16]
        kind = cell[0] & 31
        origin = read(0x91b8 + 2*i)
        if kind == 2:
            ptr, delta = 0x9f34, 0x188
        elif kind == 3:
            ptr, delta = 0x9f98, 0x17e
        elif kind in (8, 12, 13, 17, 19, 20):
            ptr, delta = 0xa1f6, 0xbc
        elif kind in (9, 14, 15, 16, 18):
            ptr, delta = 0xa1ec, 0xd4
        else:
            continue
        height = cell[5 if kind == 20 else 3]
        offset = origin + delta - read(0x907e + 2*height)
        _stamp(read, front, ptr+4, offset, read(ptr), read(ptr+2))
        if kind == 20:
            ptr = 0xa1ec
            _stamp(read, front, ptr+4, offset+24, read(ptr), read(ptr+2))
    return front


def patch_foreground(read, front) -> tuple[int, int]:
    """Apply the two $92:A23E single-strip markers in column scan order."""
    if len(front) != _WORDS:
        raise ValueError('Invalid road plane size')
    counts = []
    for descriptor, handler in ((0xa23e, 0xa251), (0xa244, 0xa24c)):
        if read(descriptor) != 1 or read(descriptor+4) != handler:
            raise ValueError('Invalid course marker descriptor')
        match = read(descriptor+2)
        result = read(0xa274 + 2*len(counts))
        hits = 0
        for x in range(_COLS-1, -1, -1):
            for pos in range(_WORDS-_COLS+x, -1, -_COLS):
                if front[pos] & 0xfffd != match:
                    continue
                flip = front[pos] & 2
                delta = _signed(read(0xa270 + flip))
                target = pos + delta // 2
                if delta & 1 or not 0 <= target < _WORDS:
                    raise ValueError('Course marker outside the map')
                front[target] = result | flip
                hits += 1
        counts.append(hits)
    if read(0xa24a):
        raise ValueError('Unterminated course marker list')
    return tuple(counts)
