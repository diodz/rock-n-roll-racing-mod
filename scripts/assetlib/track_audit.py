"""Compare independently expanded tracks with a fresh instrumented WASM run."""
from __future__ import annotations

import struct
import subprocess

from .catalog import ROOT, digest
from .dependencies import EVIDENCE
from .graphics import PLANETS
from .track_maps import GRID_SEED, decode_map
from .track_graphics import verify_graphics
from .tracks import CAPTURE, MAP_BYTES, _layout, _logic, encode_track


# In addition to the standard grid, capture the full terrain digest, three
# RNG checkpoints, the loaded layout and the two planes before pickups.
AUDIT = struct.Struct(CAPTURE.format + f'32s10s10s10s1235s{MAP_BYTES}s{MAP_BYTES}s')
TRACKS = set(range(1, 37))
GRAPHICS_TABLES = (
    (0x214c, 0x2164, 'Planet palette cycle selectors'),
    (0x4d16, 0x4d42, 'Minimap symbols for cell types 2 through 23'),
    (0x5cfe, 0x5d33, 'Pickup selectors, type offsets and count rows'),
    (0x638f, 0x63a3, 'Pickup decal pairs'),
    (0xc61a, 0xc644, 'Palette cycle ranges, direction and delay'),
    (0x9755c, 0x97ad2, 'Twenty minimap snow animation frames and terminator'),
)


def verified_evidence(offsets):
    """Count only individual bank 92 words that the decoder actually read.
    Exclude the alternate marker already identified by the original audit.
    """
    known = {i for a,b,_,_ in EVIDENCE for i in range(a,b)}
    intervals = []
    for pos in sorted(offsets - known):
        if not 0x90000 <= pos < 0x98000:
            raise ValueError('Track template address outside bank 92')
        if intervals and intervals[-1][1] == pos:
            intervals[-1][1] += 1
        else:
            intervals.append([pos, pos+1])
    return [*EVIDENCE,
            *((a,b,'Course templates and placement tables','scripts/assetlib/track_maps.py')
              for a,b in intervals),
            *((a,b,label,'scripts/assetlib/track_graphics.py') for a,b,label in GRAPHICS_TABLES)]


def schedule(rom):
    planets = {}
    for planet in range(len(PLANETS)):
        start, count = 0x2aa + rom[0x2a4+planet], rom[0x29e+planet]
        for track in rom[start:start+count]:
            if planets.setdefault(track, planet) != planet:
                raise ValueError(f'Track {track} assigned to multiple planets')
    if set(planets) != TRACKS or set(planets.values()) != set(range(6)):
        raise ValueError('Incomplete course schedule')
    return planets


def compare_grids(rom, resources, data):
    if len(data) != len(TRACKS)*AUDIT.size:
        raise ValueError('Incomplete track audit capture')
    planets = schedule(rom)
    offsets, seen, results = set(), set(), []
    for track, *fields in AUDIT.iter_unpack(data):
        if track not in TRACKS or track in seen:
            raise ValueError(f'Unexpected or duplicate track {track}')
        seen.add(track)
        planet = planets[track]
        grid = fields[:-7]
        full, seed, loaded_seed, pickup_seed, loaded, back, front = fields[-7:]
        raw = resources[0x96+track]
        layout = _layout(raw)
        if loaded != raw[:-1] or encode_track(layout, raw) != raw:
            raise ValueError(f'Track {track} loaded layout differs')
        if grid[:4] != [planet, layout['laps'], layout['startCell'], layout['startOffset']]:
            raise ValueError(f'Track {track} grid metadata differs')
        if seed != GRID_SEED or loaded_seed != bytes([track]) + GRID_SEED[1:]:
            raise ValueError(f'Track {track} menu fixture seed differs')
        _logic(rom, layout, planet, grid[4])
        decoded = decode_map(rom, resources, track, planet, offsets=offsets)
        if pickup_seed != decoded.pickup_seed:
            raise ValueError(f'Track {track} pickup seed differs')
        for label, actual, reference in [('background', decoded.scenery, back),
                                         ('foreground', decoded.front, front)]:
            if actual != reference:
                i = next(i for i,(a,b) in enumerate(zip(actual, reference)) if a != b)
                raise ValueError(f'Track {track} pre-pickup {label} differs at row {i//192}, strip {i%192//2}')
        art = verify_graphics(rom, resources, track, grid, decoded.back, decoded.front,
                              decoded.extra_rows, decoded.extra_groups, full)
        normal, alternate = decoded.marker_hits
        results.append(dict(track=track, planet=PLANETS[planet], layoutSha256=digest(loaded),
                            runtimeCellsSha256=digest(grid[4]), scenerySha256=digest(back),
                            normalMarkers=normal, alternateMarkers=alternate, **art))
    totals = {key:sum(row[key] for row in results)
              for key in ('pixels','objects','pickupStrips','normalMarkers','alternateMarkers')}
    evidence = verified_evidence(offsets)
    report = dict(tracks=len(results), planets=len(PLANETS), cells=len(results)*64,
                  terrainSize=[3072,912], gridTicks=32, templateBytes=len(offsets),
                  newlyIdentified=sum(b-a for a,b,_,_ in evidence[len(EVIDENCE):]),
                  **totals, results=results)
    return report, evidence


def audit_tracks(rom, resources):
    # No cache here. The audit must compare the engine built in this checkout.
    helper = ROOT/'scripts/assetlib/track-snapshots.mjs'
    data = subprocess.check_output(['node', helper, digest(rom), '--audit'], cwd=ROOT, timeout=1200)
    return compare_grids(rom, resources, data)
