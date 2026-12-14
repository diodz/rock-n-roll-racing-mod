"""Regenerate public library metadata from a verified private import."""
from assetlib.library import prepare
from dev import LOCAL_ROM, validated_rom

if __name__ == '__main__':
    data = prepare(validated_rom(LOCAL_ROM)[0], generate=True)
    print(f'Wrote layout metadata and a private {len(data):,}-byte library.')
