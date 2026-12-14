"""Synthetic bank 92 scenery records. No private game data required."""
import unittest

from .track_background import SIZE, STRIDE, _bands, _column, decode_background, stamp


class BackgroundTest(unittest.TestCase):
    def test_mirrored_stamp_reverses_each_row_and_sets_flip(self):
        layer = [0] * 192
        record = [2, 2, 0, 4, 10, 12, 16]
        read = lambda addr: record[addr // 2]
        stamp(read, layer, 2, 0, 2)
        self.assertEqual(layer[1:3], [10, 6])
        self.assertEqual(layer[97:99], [18, 14])
        with self.assertRaises(ValueError):
            stamp(read, layer, STRIDE, 0)

    def test_column_clips_initial_word_and_toggles_flip(self):
        words = {
            0x923a: 10, 0xa002: 0xa100, 0xa110: 0xa200,
            0xa200: 3, 0xa202: 0xa300,
            # No entry at 0xa300. That source row is outside the layer.
            0xa302: 6, 0xa304: 8,
        }
        layer = [0] * (SIZE // 2)
        _column(words.__getitem__, layer, 0xa000, SIZE, 1, 2, 2, 3)
        self.assertEqual(layer[-96], 4)
        self.assertEqual(layer[-192], 10)

    def test_stacked_bands_have_separate_sources(self):
        words = {
            0xa004: 0xa100, 0xa100: 0xfffe,
            0xa102: 2, 0xa104: 1, 0xa106: 0xb000,
            0xa108: 1, 0xa10a: 2, 0xa10c: 0xb100, 0xa10e: 0,
            0xb000: 11, 0xb002: 22, 0xb100: 33, 0xb102: 44,
        }
        layer = [0] * (SIZE // 2)
        _bands(words.__getitem__, layer, 0xa000, 2, 2)
        self.assertEqual(layer[:288:96], [11, 22, 33])
        self.assertEqual(layer[193], 44)
        words[0xa104] = 0
        with self.assertRaises(ValueError):
            _bands(words.__getitem__, layer, 0xa000, 2, 2)

    def test_raw_effect_slot_precedes_physics_remapping(self):
        cells = bytearray(1024)
        cells[0], cells[6], cells[14], cells[15] = 7, 1, 2, 1
        words = {
            0x9166: 0, 0x9176: 0, 0x91a6: 0, 0x9196: 1,
            0x91b8: STRIDE, 0x9080: STRIDE, 0xa74b: 0xb000,
            0xa76b: 4, 0xa76d: 2,
            0xb000: 2, 0xb002: 1, 0xb006: 12, 0xb008: 16,
        }
        layer = decode_background(words.__getitem__, cells, 1)
        self.assertEqual(layer[:5], [1, 1, 18, 14, 1])
        with self.assertRaises(ValueError):
            decode_background(words.__getitem__, cells[:-1], 1)
