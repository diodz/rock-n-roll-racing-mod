"""Static map expansion and starting-grid placement, independent of the emulator."""
from __future__ import annotations

from dataclasses import dataclass
import struct

from .catalog import word
from .track_background import decode_background
from .track_foreground import decode_foreground, patch_foreground
from .track_graphics import place_pickups
from .track_scenery import Scenery


# Stable two-player career fixture, just before the last car confirmation.
# $80:8071 seeds all ten bytes from the menu timer. Other races may differ.
GRID_SEED = bytes([0xfb]) * 10
PLANE = struct.Struct('<10944H')  # 96 strips x 114 visible rows


@dataclass(frozen=True)
class TrackMap:
    scenery: bytes   # background before pickups
    back: bytes
    front: bytes
    extra_rows: bytes
    extra_groups: bytes
    marker_hits: tuple[int, int]
    pickup_seed: bytes


def decode_map(rom, resources, track, planet, *, seed=GRID_SEED, difficulty=2, offsets=None):
    """Build both layers directly from private records. Optionally collect
    the exact physical byte addresses of template and dispatch table reads.
    """
    if not 1 <= track <= 36 or not 0 <= planet < 6 or len(seed) != 10:
        raise ValueError('Invalid track parameters')
    terrain = rom[0x4320+planet]
    cells = resources[0x96+track][:1024]

    def read(address):
        if not 0x8000 <= address < 0xffff:
            raise ValueError(f'Invalid course pointer 92:{address:04X}')
        pos = 0x90000 + (address-0x8000)
        if offsets is not None:
            offsets.update((pos, pos+1))
        return word(rom, pos)

    back = decode_background(read, cells, terrain)
    front = decode_foreground(read, cells, terrain)
    hits = patch_foreground(read, front)
    handler = Scenery(read, back, front, track).decorate(terrain)
    # The handler address aliases two bytes in the pickup stream. On NHO
    # the last matched pattern overwrites the original theme dispatch.
    state = bytearray(seed)
    state[0] = track
    struct.pack_into('<H', state, 2, handler)
    scenery = PLANE.pack(*back[:96*114])
    roads = PLANE.pack(*front[:96*114])
    ground, rows, groups = place_pickups(rom, resources, track, planet, scenery,
                                         roads, state, difficulty=difficulty)
    return TrackMap(scenery, ground, roads, rows, groups, hits, bytes(state))
