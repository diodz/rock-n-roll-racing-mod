"""Synthetic checks for track construction, coverage and the audit protocol."""
import unittest

from .dependencies import EVIDENCE
from .track_audit import compare_grids, schedule, verified_evidence
from .track_scenery import RandomStream, Scenery, ROWS, WIDTH
from .tracks import MAP_BYTES, render_layers


class TrackAuditTest(unittest.TestCase):
    def test_random_carry_and_overlapping_register(self):
        # FFFE + 1 + 2 wraps to 1. The high add must see the new byte
        # at +6 and the carry, giving 0206 + 010A + 1 = 0311.
        stream = RandomStream(bytes.fromhex('feff0602000a03040506'))
        self.assertEqual(stream(), 0x0a00)
        self.assertEqual(stream.state, bytes.fromhex('02000a01001101001103'))
        self.assertEqual(stream(), 0x1100)
        with self.assertRaises(ValueError):
            RandomStream(bytes(9))
        with self.assertRaises(ValueError):
            stream.choose(7, 8, 10)

    def test_bottom_up_fill_and_flags(self):
        data = {0:2, 2:8, 4:0, 8:1, 10:2, 12:2, 14:4, 16:8}
        back, front = [16]*(WIDTH*ROWS), [0x4003]*(WIDTH*ROWS)
        back[-1], back[-1-WIDTH], back[-1-2*WIDTH] = 0, 2, 0
        scenery = Scenery(data.__getitem__, back, front, 1)
        scenery.fill(0)
        self.assertEqual(back[-1::-WIDTH][:3], [10, 6, 0])
        scenery.clean()
        self.assertEqual(set(front), {2})
        with self.assertRaises(ValueError):
            Scenery(data.__getitem__, back[:-1], front, 1)

    def test_schedule_and_capture_rejection(self):
        rom = bytearray(0x300)
        for i in range(6):
            rom[0x29e+i], rom[0x2a4+i] = 7, i*7
            start = 0x2aa+i*7
            rom[start:start+7] = bytes([i*6+1, *range(i*6+1,i*6+7)])
        self.assertEqual(schedule(rom), {n:(n-1)//6 for n in range(1,37)})
        rom[0x2aa] = 36
        with self.assertRaisesRegex(ValueError, 'multiple planets'):
            schedule(rom)
        with self.assertRaisesRegex(ValueError, 'Incomplete track audit'):
            compare_grids(rom, {}, b'')

    def test_coverage_keeps_gaps_and_subtracts_existing_evidence(self):
        result = verified_evidence({0x92243, 0x92244, 0x92251, 0x92252, 0x92254})
        self.assertEqual([s[:2] for s in result[len(EVIDENCE):-6]],
                         [(0x92243,0x92244),(0x92251,0x92253),(0x92254,0x92255)])
        with self.assertRaisesRegex(ValueError, 'outside bank'):
            verified_evidence({0x98000})

    def test_damaged_strip_references_fail_before_render(self):
        for ref in (1, 2, 0x2800):
            back = ref.to_bytes(2, 'little') + bytes(MAP_BYTES-2)
            with self.assertRaisesRegex(ValueError, 'Invalid terrain reference'):
                render_layers(bytes(2), bytes(8), bytes(512), bytes(256),
                              back, bytes(MAP_BYTES), b'', b'', 16)
