"""Extract, inspect and test a private Rock n' Roll Racing asset library."""
import argparse
import json
import os
import subprocess
import sys
import tempfile
from collections import Counter
from pathlib import Path

from dev import LOCAL_ROM, ROOT, validated_rom
try:
    from assetlib import audio, gameplay, graphics, graphics_pack, inventory, tracks
    from assetlib.catalog import Catalog, digest, scan, sources, write
    from assetlib.pack import ACTIVE, LIBRARY, OVERRIDES, atomic, compile_pack, convert, safe
except ModuleNotFoundError as exc:
    if exc.name == 'PIL':
        sys.exit('Install the image codec first with python -m pip install -r scripts/asset-requirements.txt')
    raise


def load():
    file = LIBRARY/'manifest.json'
    if not file.exists():
        raise ValueError('Use python scripts/assets.py extract first.')
    data = json.loads(file.read_text(encoding='utf-8'))
    if data.get('version')!=1:
        raise ValueError('Unsupported library. Run extract to refresh.')
    return data


def verify(rom, root, manifest, decoded=None):
    if manifest['cartridge'] != digest(rom):
        raise ValueError('Cartridge checksum mismatch')
    report = json.loads((root/'coverage.json').read_text(encoding='utf-8'))
    if decoded is None:
        decoded,_,current = scan(rom)
        if current != report:
            raise ValueError('Cartridge layout mismatch. Refresh the library.')
    if (manifest['coverage'] != report['coverage'] or sum(report['coverage'].values()) != len(rom)
            or sum(map(len,decoded.values())) != manifest['decodedBytes']):
        raise ValueError('Coverage totals differ from cartridge')
    cursor = 0
    for span in report['ranges']:
        end = cursor+span['length']
        if cursor != span['offset'] or digest(rom[cursor:end]) != span['sha256']:
            raise ValueError(f'Invalid cartridge range at {cursor:06x}')
        cursor = end
    if cursor != len(rom):
        raise ValueError('Incomplete cartridge byte coverage')
    for rel, sha in manifest['files'].items():
        file = safe(root,rel)
        if not file.is_file() or digest(file.read_bytes()) != sha:
            raise ValueError(f'Changed or missing original: {rel}')
    for i, data in decoded.items():
        if (root/f'originals/resources/{i:02x}.bin').read_bytes() != data:
            raise ValueError(f'Decoded resource mismatch {i:02x}')
        if manifest['files'][f'originals/compressed/{i:02x}.lzss'] != report['resources'][i]['compressedSha256']:
            raise ValueError(f'Compressed resource mismatch {i:02x}')
    totals = Counter(item['category'] for item in manifest['items'])
    required = dict(resources=187, text=229, characters=15, vehicles=5, frames=225,
                    voices=40, music=5, sounds=32, instruments=38, tracks=36, planets=6, demos=6)
    for key,count in required.items():
        if totals[key]!=count:
            raise ValueError(f'Expected {count} {key}, found {totals[key]}')
    ids = {item['id'] for item in manifest['items']}
    if len(ids) != len(manifest['items']) or sum(bool(item.get('editable')) for item in manifest['items']) != 321:
        raise ValueError('Missing or duplicate catalog entries')
    for asset in manifest['items']:
        if not ids.issuperset(asset['related']) or manifest['files'].get(asset['path']) != asset['sha256']:
            raise ValueError(f"Broken catalog reference for {asset['id']}")
        if asset['category']=='unknown' and asset['sha256'] != asset['source']['sha256']:
            raise ValueError(f"Unresolved range changed for {asset['id']}")
        for name in [asset['path'], asset.get('preview'), asset.get('animation'),
                     *asset.get('paints',[]), *asset.get('attachments',[])]:
            if name and name not in manifest['files']:
                raise ValueError(f'Missing file {name}')
        if asset.get('editable'):
            if list(convert(rom,decoded,asset,safe(root,asset['path']))):
                raise ValueError(f"Lossy round trip: {asset['name']}")
    for values in gameplay.presets(gameplay.defaults(rom)).values():
        gameplay.encode(values)
    print(f"Verified {len(manifest['files'])} files, {len(manifest['items'])} assets, built-in gameplay presets and all editable round trips.")


def check_originals():
    old = load()
    for path in LIBRARY.rglob('*'):
        if not path.is_file() or path == LIBRARY/'manifest.json':
            continue
        if digest(path.read_bytes()) != old['files'].get(path.relative_to(LIBRARY).as_posix()):
            raise ValueError(f'Preserving user changes in {path}. Move your edits out before extracting again.')


def extract(rom):
    if LIBRARY.exists():
        check_originals()
    LIBRARY.parent.mkdir(parents=True, exist_ok=True)
    OVERRIDES.mkdir(parents=True, exist_ok=True)
    resources, text, report = scan(rom)
    with tempfile.TemporaryDirectory(dir=LIBRARY.parent,prefix='extract-') as tmp:
        out = Path(tmp)/'new'
        out.mkdir()
        catalog = Catalog(out)
        print('1/4  Decoding resource directory, scenes, text, gameplay and unresolved spans…', flush=True)
        inventory.inventory(rom,out,catalog.add,resources,text,report)
        print('2/4  Decoding 15 drivers, five vehicles and 230 racing sprites…', flush=True)
        graphics.characters(rom,out,catalog.add,resources,text)
        graphics.cars(rom,out,catalog.add,resources)
        print('3/4  Extracting announcer clips and rendering the sound banks…', flush=True)
        audio.extract(rom,out,catalog.add)
        print('4/4  Building planet and course previews…', flush=True)
        tracks.extract(rom,out,catalog.add,resources)
        for entry in catalog.items.values():
            for rel in entry['related']:
                if rel in catalog.items and rel.startswith(('resource-', 'text-', 'palette-')):
                    catalog.items[rel]['related'].append(entry['id'])
        catalog.finish(report)
        manifest = json.loads((out/'manifest.json').read_text(encoding='utf-8'))
        verify(rom,out,manifest,resources)
        old = Path(tmp)/'previous'
        if LIBRARY.exists():
            # A concurrent file change should never be lost during refresh.
            check_originals()
            LIBRARY.rename(old)
        try:
            out.rename(LIBRARY)
        except OSError:
            if old.exists():
                old.rename(LIBRARY)
            raise
        print('Library:', LIBRARY)
        print('Coverage:', report['coverage'])


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('command',choices=['scan','extract','verify','explore','pack','play'])
    cli.add_argument('--port',type=int,default=8095,help='Explorer port on 127.0.0.1')
    cli.add_argument('--no-browser', action='store_true',help='Run the explorer in the foreground without opening it')
    cli.add_argument('--native',action='store_true',help='Play the active pack on Windows')
    args = cli.parse_args()
    rom, _ = validated_rom(LOCAL_ROM)
    if args.command=='scan':
        _,_,report = scan(rom)
        write(ROOT/'.local/asset-scan.json',report)
        print(f"{len(report['resources'])} resources, {report['decodedBytes']} decoded bytes.")
        print(json.dumps(report['coverage'],indent=2))
    elif args.command=='extract':
        extract(rom)
    elif args.command=='verify':
        manifest = load()
        verify(rom,LIBRARY,manifest)
        compile_pack(rom,manifest)
        resources,_ = sources(rom)
        graphics_library = graphics_pack.GraphicsPack(LIBRARY,manifest,resources)
        active = graphics_library.status(verify=True)
        print(f"Verified {len(graphics_library.items)} graphics references and {len(active['entries'])} HD images.")
        print('All enabled overrides passed validation.')
    elif args.command=='explore':
        from assetlib.explorer import serve
        if not (LIBRARY/'manifest.json').exists():
            extract(rom)
        serve(rom,load(),args.port,not args.no_browser)
    else:
        pack, changed = compile_pack(rom,load())
        atomic(ACTIVE,pack)
        print(f'Validated {len(changed)} edits, {len(pack)} bytes. {ACTIVE}')
        if args.command=='play':
            if args.native:
                subprocess.run([sys.executable,ROOT/'scripts/dev.py','run'],cwd=ROOT,
                               env={**os.environ,'RNR_ASSET_PACK':str(ACTIVE)},check=True)
            else:
                from web import open_game
                open_game(8080,mods=True)


if __name__ == '__main__':
    try:
        main()
    except (ValueError, OSError, subprocess.SubprocessError) as error:
        sys.exit(f'Asset tools: {error}')
