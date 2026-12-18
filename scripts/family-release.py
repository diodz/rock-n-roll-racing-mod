"""Prepare the normal local Family site using the same engines as hosting.

Old backups can replay different physical rules, scene changes and audio.
Build each missing historical engine in its own ignored source directory.
Use local Git history without switching branches or accessing private saves.
"""

from __future__ import annotations

import hashlib
import io
import json
from pathlib import Path
import subprocess
import sys
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
COMPAT = 'fb0c57e52466f5ac5cf644284f36edcabc6b1a7f'
PREVIOUS = 'fae9b176cad25445e6e980b690c3801f999a1667'
AWARDS = '70558041fc154f28c25319110aa227f532b99d9a'
SKID = '2d4bc066a43ba44ce469321efafde957932511c9'
# The first native deployment preceded the gameplay fixes committed with
# Phase 14. Overlay just its build, startup and library changes on Phase 13.
FIRST_FILES = (
    'scripts/web.py', 'game/CMakeLists.txt', 'game/frontend/web/CMakeLists.txt',
    'game/frontend/web/rnr_web.c', 'game/frontend/windows/rnr_app_core.c',
    'game/runtime/rnr_library.c', 'game/runtime/rnr_native_machine.c',
    'game/runtime/v10_2_machine.h',
)


def release():
    """Read the server's pinned artifacts without duplicating release digests."""
    manifest = """
        import {fileURLToPath} from 'node:url';
        import {compatDir,pins,previewDir,primaryPins,previousDir,previousPins,
            firstDir,firstPins,awardsDir,awardsPins,skidDir,skidPins} from './server/family/compat.mjs';
        console.log(JSON.stringify([[compatDir,pins],[previewDir,primaryPins],
            [previousDir,previousPins],[firstDir,firstPins],[awardsDir,awardsPins],[skidDir,skidPins]]
            .map(([dir,pair])=>[fileURLToPath(dir),Object.fromEntries(pair)])));
    """
    data = subprocess.check_output(['node', '--input-type=module', '-e', manifest], cwd=ROOT)
    return [(Path(folder), pair) for folder, pair in json.loads(data)]


def matches(folder, pins):
    try:
        return all(hashlib.sha256((folder / name).read_bytes()).hexdigest() == digest
                   for name, digest in pins.items())
    except FileNotFoundError:
        return False


def archive(folder, commit, files):
    try:
        data = subprocess.check_output(['git', 'archive', '--format=zip', commit, *files], cwd=ROOT)
    except subprocess.CalledProcessError:
        sys.exit(f'Cannot read the Family source at {commit}. Use a full Git checkout with this commit.')
    with ZipFile(io.BytesIO(data)) as source:
        source.extractall(folder)


def historical(role, pins):
    source = ROOT / '.cache/family-release' / pins['rnr.wasm'][:16]
    target = 'family' if role in ('compat', 'awards', 'skid') else 'native-only'
    output = source / '.local' / target
    if not matches(output, pins):
        print(f'Building the {role} career engine from verified history.', flush=True)
        archive(source, {'previous': PREVIOUS, 'awards': AWARDS, 'skid': SKID}.get(role, COMPAT),
                ('game', 'scripts', 'web/course-catalog.js'))
        if role == 'first':
            archive(source, PREVIOUS, FIRST_FILES)
        subprocess.run([sys.executable, '-B', 'scripts/web.py', target], cwd=source, check=True)
    return output


def main():
    engines = release()
    if all(matches(folder, pins) for folder, pins in engines):
        print('Family engines verified.')
        return
    sources = []
    for (folder, pins), role in zip(engines, ('compat', 'current', 'previous', 'first', 'awards', 'skid'), strict=True):
        if matches(folder, pins):
            source = folder
        elif role == 'skid' and matches(engines[1][0], pins):
            # The installer reads every pair before replacing the old primary.
            source = engines[1][0]
        elif role == 'current':
            source = ROOT / '.local/family'
            if not matches(source, pins):
                subprocess.run([sys.executable, '-B', 'scripts/web.py', 'family'], cwd=ROOT, check=True)
        else:
            source = historical(role, pins)
        if not matches(source, pins):
            sys.exit(f'The {role} build does not match the release. Check the source and Emscripten version.')
        sources.append(source)
    # The installer rechecks every artifact before replacing any local file.
    subprocess.run(['node', 'scripts/prepare-compat.mjs', *sources], cwd=ROOT, check=True)


if __name__ == '__main__':
    main()
