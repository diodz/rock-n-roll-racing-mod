"""Compare physical read footprints with the verified cartridge catalog.

This is an overlay. Existing private libraries stay valid and need no changes.
Offsets refer to the headerless image. All intervals are half open.
"""
from collections import Counter
import json
import struct

from .catalog import span

KINDS = {
    1: 'instruction', 2: 'cpuData', 4: 'dma', 8: 'system',
    16: 'gameplay', 32: 'camera', 64: 'course', 128: 'browser',
}

# Data flow checked against the production CPU manifest. These are first
# readers, not declarations that the surrounding ranges are homogeneous.
# The renderer uses the 192-byte rows at $7F:0000 and $7E:3500 respectively.
TRACK_READERS = {
    'background': (0x928f4a, 0x928db8, 0x92a465, 0x92a499),
    'foreground': (0x928e9d, 0x928cd5, 0x928d7f),
}


def reader_groups(flags, readers):
    groups = {}
    for name, pcs in TRACK_READERS.items():
        totals = Counter()
        intervals = []
        for offset, flag in enumerate(flags):
            if not flag:
                continue
            pc = struct.unpack_from('<I', readers, offset * 4)[0]
            if pc not in pcs:
                continue
            totals[f'{pc:06X}'] += 1
            if intervals and intervals[-1][1] == offset:
                intervals[-1][1] += 1
            else:
                intervals.append([offset, offset+1])
        groups[name] = dict(observed=sum(totals.values()), firstDataReaders=dict(totals),
                            observedIntervals=intervals)
    return groups


# These have a narrower meaning than the unresolved ranges containing them.
# Only declare the exact indexes used by each verified consumer.
EVIDENCE = (
    (0x216c, 0x216e, 'Extra driver fallback paint', 'game/runtime/rnr_mods.c'),
    (0x5b8c, 0x5bac, 'Camera horizontal lead by heading', 'game/frontend/web/rnr_web.c'),
    (0x5bcc, 0x5bec, 'Camera vertical lead by heading', 'game/frontend/web/rnr_web.c'),
    (0xb62a, 0xb630, 'Planet rival selection offsets', 'game/runtime/rnr_roster.c'),
    (0xfeb8, 0xff0c, 'Three prize rows of seven packed-decimal amounts', 'game/runtime/rnr_gameplay.c'),
    (0x92244, 0x9224c, 'Second course marker descriptor', 'game/runtime/rnr_course.h'),
    (0x9224c, 0x92251, 'Alternate course handler instructions', 'game/runtime/rnr_course.h'),
)


def unpack_trace(raw, size, cartridge):
    header, sep, payload = raw.partition(b'\n')
    if not sep:
        raise ValueError('Missing trace header')
    info = json.loads(header)
    names = info['stages']
    if info['version'] != 1 or info['cartridge'] != cartridge:
        raise ValueError('Trace version or cartridge mismatch')
    if not names or len(set(names)) != len(names) or len(payload) != size * (len(names)+4):
        raise ValueError('Invalid trace stages or size')
    stages = {name:payload[i*size:(i+1)*size] for i, name in enumerate(names)}
    return info, stages, payload[len(names)*size:]


def counts(mask):
    freq = Counter(mask)
    return dict(unique=len(mask)-freq[0], byConsumer={
        name:sum(n for bits, n in freq.items() if bits & flag)
        for flag, name in KINDS.items()
    })


def summarize(catalog, stages, readers, evidence=EVIDENCE):
    size = catalog['size']
    if not stages or any(len(mask) != size for mask in stages.values()) or len(readers) != 4*size:
        raise ValueError('Invalid footprint size')
    # OR across stages, preserving offsets accessed for several purposes.
    combined = 0
    for mask in stages.values():
        combined |= int.from_bytes(mask, 'little')
    union = combined.to_bytes(size, 'little')
    groups = {}
    unresolved = bytearray(size)
    cursor = 0
    for item in catalog['ranges']:
        a, b = item['offset'], item['offset'] + item['length']
        if a != cursor or b <= a or b > size:
            raise ValueError('Catalog must partition the full image')
        groups.setdefault(item['kind'], bytearray()).extend(union[a:b])
        if item['kind'] == 'unresolved':
            unresolved[a:b] = b'\x01'*(b-a)
        cursor = b
    if cursor != size:
        raise ValueError('Incomplete catalog')

    pending = unresolved.copy()
    identified = []
    for a,b,name,source in evidence:
        if not 0 <= a < b <= size or pending.count(1,a,b) != b-a:
            raise ValueError(f'Overlapping or stale evidence for {name}')
        pending[a:b] = bytes(b-a)
        identified.append(dict(**span(a,b), name=name, source=source, observed=counts(union[a:b])['unique']))

    def breakdown(flags):
        rows = []
        for r in catalog['ranges']:
            if r['kind'] != 'unresolved':
                continue
            a,b = r['offset'],r['offset']+r['length']
            selected = [i for i in range(a,b) if flags[i] and union[i]]
            if not selected:
                continue
            # First data-reading instruction per physical byte, not frequency.
            pcs = Counter(struct.unpack_from('<I', readers, 4*i)[0] for i in selected if union[i] & 2)
            if 0 in pcs:
                raise ValueError('CPU data without its first reader')
            runs = []
            for i in selected:
                if not runs or runs[-1][1] != i:
                    runs.append([i,i+1])
                else:
                    runs[-1][1] += 1
            rows.append(dict(**span(a,b),observed=len(selected),observedIntervals=runs,
                             consumers=counts(bytes(union[i] for i in selected))['byConsumer'],
                             firstDataReaders={f'{pc:06X}':n for pc,n in pcs.most_common()},
                             stages={label:sum(bool(data[i]) for i in selected) for label,data in stages.items()
                                     if any(data[i] for i in selected)}))
        rows.sort(key=lambda row:(-row['observed'],row['offset']))
        total = flags.count(1)
        observed = sum(row['observed'] for row in rows)
        return dict(total=total,observed=observed,unobserved=total-observed,regions=rows)

    return dict(physicalBytes=size, observed=counts(union),
                stages={name:counts(data) for name,data in stages.items()},
                catalog={k:dict(size=len(v),**counts(v)) for k,v in groups.items()},
                unresolved=breakdown(unresolved),identified=identified,remaining=breakdown(pending),
                trackReaderCandidates=reader_groups(pending, readers))
