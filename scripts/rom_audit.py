"""Measure offline cartridge dependencies. No change to the game or extracted library."""
import argparse
import json
import subprocess
import sys

from assetlib.catalog import scan
from assetlib.dependencies import EVIDENCE, summarize, unpack_trace
from dev import LOCAL_ROM, ROOT, ROM_SHA256, validated_rom


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--tracks', action='store_true', help='Decode and verify all 36 grids and complete terrain images')
    parser.add_argument('--compare', action='store_true', help='Require identical output from the regular family engine')
    args = parser.parse_args()
    out = ROOT / '.local/rom-audit'
    for folder in ['rom-audit'] + (['family'] if args.compare else []):
        if not all((ROOT / '.local' / folder / name).is_file() for name in ('rnr.js','rnr.wasm')):
            target = 'audit' if folder == 'rom-audit' else 'family'
            parser.error(f'Build the engine first with python scripts/web.py {target}')
    rom, headered = validated_rom(LOCAL_ROM)
    if headered:
        parser.error('Import the headerless game with scripts/dev.py import-rom first.')
    resources, _, catalog = scan(rom)
    command = ['node', 'scripts/rom-audit.mjs', ROM_SHA256]
    if args.tracks:
        command.append('--tracks')
    if args.compare:
        command.append('--compare')
    result = subprocess.run(command, cwd=ROOT, stdout=subprocess.PIPE, check=True)
    info, stages, readers = unpack_trace(result.stdout, len(rom), ROM_SHA256)
    if info['compared'] != args.compare or ('all-36-grids' in stages) != args.tracks:
        raise ValueError('Incomplete audit')
    evidence = EVIDENCE
    if args.tracks:
        from assetlib.track_audit import audit_tracks
        print('Verifying layouts, layers, pickups and full terrain against fresh WASM grids...', flush=True)
        tracks, evidence = audit_tracks(rom, resources)
        if args.compare:
            expected = dict(maps=tracks['tracks'], pickups=tracks['tracks'],
                            standard=tracks['normalMarkers'], alternate=tracks['alternateMarkers'],
                            clones=tracks['pickupStrips'])
            if info.get('libraryGrids') != expected:
                raise ValueError(f"Independent WASM grid totals differ: {info.get('libraryGrids')} vs {expected}")
    report = summarize(catalog, stages, readers, evidence)
    if args.tracks:
        report['trackVerification'] = tracks
        print(f"{tracks['tracks']} tracks matched, {tracks['pixels']:,} pixels and "
              f"{tracks['objects']} pickup pairs. {tracks['newlyIdentified']:,} additional bytes identified.")
    path = out / 'report.json'
    tmp = path.with_suffix('.tmp')
    tmp.write_text(json.dumps(dict(run=info, **report), indent=2) + '\n', encoding='utf-8')
    tmp.replace(path)
    print(f"{info['ticks']:,} simulated ticks, {info['checkpoints']} checkpoints.")
    if args.compare:
        print('State hashes, audio, camera pixels and HD buffers matched the family build.')
    print(f"Observed {report['observed']['unique']:,} distinct cartridge offsets.")
    for key in ['unresolved','remaining']:
        row = report[key]
        print(f"{key.capitalize()}, {row['observed']:,} observed, {row['unobserved']:,} unobserved, "
              f"{row['total']:,} total.")
    for layer, group in report['trackReaderCandidates'].items():
        print(f"First read by {layer} track routines, {group['observed']:,} pending bytes.")
    print('Largest remaining catalog regions by observed bytes')
    for row in report['remaining']['regions'][:8]:
        pc = next(iter(row['firstDataReaders']), 'none')
        print(f"  {row['cpu']}    {row['observed']:5,} bytes    leading CPU reader {pc}")
    print(f"Local audit report saved to {path}")


if __name__ == '__main__':
    try:
        main()
    except (OSError, ValueError, subprocess.CalledProcessError) as exc:
        sys.exit(str(exc))
