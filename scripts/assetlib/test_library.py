"""Check the browser package in memory. Only synthetic tests write temporary files."""
import csv
import hashlib
from pathlib import Path
import re
import struct
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from . import library


PRIVATE = library.ROOT / ".local/rom/Rock n' Roll Racing (USA).sfc"
HEADER = 'game/runtime/rnr_library_layout.h'
JS = 'web/library.js'


def sha(data):
    return hashlib.sha256(data).hexdigest()


def fake_scan(*holes):
    ranges = [dict(kind='CPU instructions', offset=a, length=b-a) for a, b in holes]
    return patch.object(library, 'scan', return_value=({}, [], dict(ranges=ranges)))


def synthetic():
    raw = bytearray(range(256)) * (library.SIZE // 256)
    for a, b in library.PADDING:
        raw[a:b] = bytes(b-a)
    return raw


class BrowserLibrary(unittest.TestCase):
    def unpack(self, package, spans):
        """Read the binary directory independently of the packer."""
        magic, count = struct.unpack_from('<8sI', package)
        self.assertEqual(magic, b'RNRLIB01')
        self.assertEqual(count, len(spans))
        self.assertTrue(3 < count <= 256)
        self.assertEqual(spans[:3], library.BLOCKS)
        self.assertEqual(spans[3:], sorted(spans[3:]))
        cursor = 12 + 8*count
        restored, present = bytearray(library.SIZE), bytearray(library.SIZE)
        for i, span in enumerate(spans):
            start, length = struct.unpack_from('<II', package, 12 + 8*i)
            end = start + length
            self.assertEqual((start, end), span)
            self.assertTrue(start < end <= library.SIZE)
            self.assertFalse(any(present[start:end]))
            present[start:end] = bytes([1])*length
            restored[start:end] = package[cursor:cursor+length]
            cursor += length
        self.assertEqual(cursor, len(package))
        return restored, present

    def test_sparse_index_and_private_payload(self):
        raw = synthetic()
        holes = [(0, 5), (9, 14), (14, 20), (0x91abc, 0x91ac0)]
        with fake_scan(*holes):
            spans = library.sections(raw)
        data = library.pack(raw, spans)
        restored, present = self.unpack(data, spans)
        for a, b in [*holes, library.ALTERNATE, *library.PADDING]:
            self.assertFalse(any(present[a:b]))
            raw[a:b] = bytes(b-a)
        self.assertEqual(sha(restored), sha(raw))
        self.assertTrue(all(present[5:9]))
        self.assertEqual(present.count(0), sum(b-a for a, b in
                                               [*holes, library.ALTERNATE, *library.PADDING]))

    def test_padding_and_reserved_region_guards(self):
        raw = synthetic()
        with fake_scan():
            for a, b in library.PADDING:
                for pos in (a, b-1):
                    raw[pos] = 1
                    with self.assertRaisesRegex(ValueError, 'padding'):
                        library.sections(raw)
                    raw[pos] = 0
        for a, b in [*library.BLOCKS, *library.PADDING, library.ALTERNATE]:
            for pos in (a, b-1):
                with fake_scan((pos, pos+1)), self.assertRaisesRegex(ValueError, 'overlaps'):
                    library.sections(raw)

    def test_pinned_bindings_and_package_only_startup(self):
        with TemporaryDirectory() as directory:
            root = Path(directory)
            header, js = root/HEADER, root/JS
            header.parent.mkdir(parents=True)
            js.parent.mkdir(parents=True)
            suffix = '// End of layout\n// Keep the reader.\n'
            js.write_text(suffix, encoding='utf-8')
            package = root/'private/game.rnrlib'
            raw = synthetic()
            with patch.object(library, 'ROOT', root), patch.object(library, 'PACKAGE', package), fake_scan((0, 4)):
                data = library.prepare(raw, generate=True)
                h = header.read_text(encoding='utf-8')
                source = js.read_text(encoding='utf-8')
                self.assertTrue(source.endswith(suffix))
                self.assertIn(f"SOURCE_SHA256='{sha(raw)}'", source)
                self.assertIn(f"LIBRARY_SHA256='{sha(data)}'", source)
                self.assertIn(f'LIBRARY_SIZE={len(data)};', source)
                js_ranges = [(int(a, 16), int(b, 16)) for a, b in
                             re.findall(r'\[(0x[\da-f]+),(0x[\da-f]+)\]', source)]
                self.assertEqual(js_ranges, library.sections(raw))
                self.assertIn(f'RNR_LIBRARY_SIZE {len(data)}u', h)
                self.assertEqual(''.join(re.findall(r'0x([a-f0-9]{2})', h)), sha(data))
                with patch.object(Path, 'write_bytes', side_effect=AssertionError('Unnecessary rewrite')):
                    self.assertEqual(sha(library.prepare(raw)), sha(data))
                    self.assertEqual(sha(library.prepare()), sha(data))
                # Source identity covers omitted code too. Do not replace a
                # good package if the source or public bindings are stale.
                raw[1] ^= 1
                with self.assertRaisesRegex(ValueError, 'pinned'):
                    library.prepare(raw)
                raw[1] ^= 1
                header.write_text(h + '// stale', encoding='utf-8')
                with self.assertRaisesRegex(ValueError, 'pinned'):
                    library.prepare(raw)
                self.assertEqual(sha(package.read_bytes()), sha(data))
                for pos in (0, 12, len(data)-1):
                    damaged = bytearray(data)
                    damaged[pos] ^= 1
                    package.write_bytes(damaged)
                    with self.assertRaisesRegex(ValueError, 'checksum'):
                        library.prepare()

    @unittest.skipUnless(PRIVATE.is_file(), 'Private USA import unavailable')
    def test_real_import_excludes_code_and_restores_every_bus_byte(self):
        raw = PRIVATE.read_bytes()
        self.assertEqual(len(raw), library.SIZE)
        spans = library.sections(raw)
        data = library.pack(raw, spans)
        h, layout = library.bindings(raw, spans, data)
        self.assertEqual(h, (library.ROOT/HEADER).read_text(encoding='utf-8'))
        source = (library.ROOT/JS).read_text(encoding='utf-8')
        self.assertEqual(layout, source.split('// End of layout')[0])
        restored, present = self.unpack(data, spans)
        # Plan bytes supply operand aliases and interrupt dummy reads. Parse
        # the generated records separately from the catalog's CSV reader.
        plans, last_key = {}, -1
        timing = library.ROOT / 'game/generated/current/v10_2/timing/js_v10_2_timing.c'
        for row in timing.read_text(encoding='utf-8').splitlines():
            if not row.lstrip().startswith('{0x'):
                continue
            fields, _, values = row.strip()[1:].partition(',{')
            fields = fields.split(',')
            key, address, length = (int(fields[i].rstrip('u'), 0) for i in (0, 1, 5))
            self.assertEqual(key >> 3, address)
            self.assertTrue(1 <= length <= 4)
            self.assertGreater(key, last_key)  # The runtime uses binary search.
            last_key = key
            plans[key] = bytes(int(v.rstrip('u'), 0) for v in values.split('}')[0].split(','))[:length]
        self.assertEqual(len(plans), 24835)
        code = bytearray(library.SIZE)
        manifest = library.ROOT / 'game/docs/V10.2-SCPU-PRODUCTION-MANIFEST.csv'
        with manifest.open(encoding='utf-8-sig') as file:
            for row in csv.DictReader(file):
                key = int(row['key_hex'], 16)
                plan = plans.pop(key)
                self.assertEqual(len(plan), int(row['length']))
                pos = int(row['physical'], 16)
                bank, low = divmod(pos, 0x8000)
                cpu = ((0x80 | bank) << 16) | 0x8000 | low
                self.assertIn(key >> 3, (cpu, 0x8000 | low) if bank == 0 else (cpu,))
                self.assertLessEqual(low + len(plan), 0x8000)
                end = pos + len(plan)
                self.assertTrue(plan == raw[pos:end], f'Timing plan mismatch at {pos:x}')
                self.assertFalse(any(present[pos:end]))
                code[pos:end] = bytes([1])*len(plan)
                restored[pos:end] = plan
        self.assertFalse(plans)
        self.assertEqual(code.count(1), 57192)
        # The alternate marker has a small hand-written handler outside
        # the generated plans. It also has to stay out of the library.
        a, b = library.ALTERNATE
        self.assertFalse(any(present[a:b]) or any(code[a:b]))
        runtime = (library.ROOT / 'game/runtime/rnr_library.c').read_text(encoding='utf-8')
        alternate = re.search(r'\balternate\[\]\s*=\s*\{([^}]+)\}', runtime)
        self.assertIsNotNone(alternate)
        values = bytes(int(v.strip().rstrip('uU'), 0) for v in alternate.group(1).split(','))
        self.assertEqual(len(values), b-a)
        restored[a:b] = values
        for first, end in library.PADDING:
            self.assertFalse(any(present[first:end]) or any(raw[first:end]))
        omitted = code.count(1) + b-a + sum(end-first for first, end in library.PADDING)
        self.assertEqual(present.count(0), omitted)
        self.assertEqual(sha(restored), sha(raw))
