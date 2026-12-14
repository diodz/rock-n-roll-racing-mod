"""Synthetic construction tests, independent of the private game data."""
import unittest

from .track_foreground import _stamp, decode_foreground, iter_road, patch_foreground


def _cells(kind, heights):
    data = bytearray(1024)
    data[0] = kind
    data[3:10] = bytes(heights)
    return data


class RoadTemplates(unittest.TestCase):
    def test_reverse_grade_and_composite_phase(self):
        table = {0x91a6: 2, 0x91b8: 500}
        cells = _cells(7, [0, 1, 3, 1, 2, 1, 3])
        parts = list(iter_road(lambda a: table.get(a, 0), cells, 1))
        self.assertEqual([p.origin for p in parts], [710, 900, 1090, 1280, 1470, 500])
        self.assertEqual([p.slope for p in parts[:-1]], [0, 3, 1, 4, 0])
        self.assertEqual([p.phase for p in parts], [0, 2, 0, 2, 0, 2])
        self.assertEqual([p.flip for p in parts], [2]*5 + [0])
        self.assertTrue(parts[-1].record)
        cells[9] = 4
        with self.assertRaisesRegex(ValueError, 'slope'):
            list(iter_road(lambda a: table.get(a, 0), cells, 1))

    def test_stamp_modes_and_bounds(self):
        layer = [1, 4, 0xffff, 16]
        source = {0: 0, 2: 12, 4: 0x8001, 6: 0x8000}
        _stamp(source.__getitem__, layer, 0, 0, 4, 1, flip=2)
        self.assertEqual(layer, [1, 14, 0, 16])
        for address in (-2, 3, 8):
            with self.assertRaisesRegex(ValueError, 'outside'):
                _stamp(source.__getitem__, layer, 2, address, 1, 1)

    def test_crossing_heights_and_overlay_order(self):
        # The crossing uses height at +5 for the road and both post details.
        cells = _cells(20, [0, 0, 1, 0, 0, 0, 0])
        table = {0x91b8: 400, 0x9080: 192,
                 0x9bb2: 0xfffe, 0x9bb4: 1, 0x9bb6: 1, 0x9bb8: 22,
                 0xa1f6: 1, 0xa1f8: 1, 0xa1fa: 36,
                 0xa1ec: 1, 0xa1ee: 1, 0xa1f0: 52}
        layer = decode_foreground(lambda a: table.get(a, 0), cells, 1)
        self.assertEqual([(i, v) for i, v in enumerate(layer) if v],
                         [(103, 22), (198, 36), (210, 52)])

    def test_both_markers_and_flip(self):
        table = {0xa23e: 1, 0xa240: 8, 0xa242: 0xa251,
                 0xa244: 1, 0xa246: 12, 0xa248: 0xa24c, 0xa24a: 0,
                 0xa270: 0xfffc, 0xa272: 0xfffa, 0xa274: 16, 0xa276: 20}
        layer = [0]*(115*96)
        layer[5], layer[10] = 8, 14
        self.assertEqual(patch_foreground(table.__getitem__, layer), (1, 1))
        self.assertEqual((layer[3], layer[7]), (16, 22))
        layer[0] = 8
        with self.assertRaisesRegex(ValueError, 'outside'):
            patch_foreground(table.__getitem__, layer)
