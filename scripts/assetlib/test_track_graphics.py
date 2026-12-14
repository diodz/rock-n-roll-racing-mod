"""Synthetic terrain tests, with no ROM or engine build."""
import hashlib
import struct
import unittest
from unittest.mock import patch

from PIL import Image

from . import track_graphics as art
from .catalog import word
from .tracks import MAP_BYTES


class TrackGraphicsTest(unittest.TestCase):
    def test_palette_cycles_direction_and_countdown(self):
        rom = bytearray(0xc644)
        rom[0x214c:0x2150] = bytes([0, 1, 255, 255])
        struct.pack_into('<HH', rom, 0xc61a, 2, 8)
        struct.pack_into('<HH', rom, 0xc628, 6, 12)
        rom[0xc637] = 255
        rom[0xc63d] = 2
        palette = struct.pack('<7H', 99, 1, 2, 3, 4, 5, 6).ljust(256, b'\0')

        def step(n):
            return struct.unpack_from('<7H', art.grid_palette(rom, palette, 0, n))

        self.assertEqual(step(0), (0, 1, 2, 3, 4, 5, 6))
        self.assertEqual(step(1), (0, 3, 1, 2, 5, 6, 4))
        self.assertEqual(step(3), (0, 3, 1, 2, 4, 5, 6))
        self.assertEqual(step(4), (0, 2, 3, 1, 5, 6, 4))
        rom[0xc61a] = 1
        with self.assertRaisesRegex(ValueError, 'span'):
            step(4)

    def test_snow_masks_only_blank_minimap_cells(self):
        rom = bytearray(0x97ad2)
        struct.pack_into('<HH', rom, 0x4d16, 0x2000, 0x2055)
        layout = bytes([2, 3] + [2]*62)
        layout = b''.join(bytes([i])+bytes(15) for i in layout)
        pos = 0x9755c
        for i in range(20):
            count = 17 if i else 16
            struct.pack_into('<H', rom, pos, count)
            if i == 15:
                struct.pack_into('<6H', rom, pos+2, 0x3c21, 0x2071, 0x3c22, 0x2070, 0x3c41, 0x2070)
            pos += 2 + 4*count
        struct.pack_into('<H', rom, pos, 0xffff)
        base = art._minimap(rom, layout, 0)
        self.assertEqual(art._minimap(rom, layout, 4, 14), base)
        animated = art._minimap(rom, layout, 4)
        self.assertEqual((word(animated, 0), word(animated, 2), word(animated, 16)), (0x2071, 0x2055, 0x2070))
        rom[pos] = 0
        with self.assertRaisesRegex(ValueError, 'Incomplete'):
            art._minimap(rom, layout, 4)

    def test_pickups_reject_blocked_cells_and_clone_right_first(self):
        rom = bytearray(0x63a3)
        rom[0x4326] = 1
        rom[0x5d1b] = 4
        rom[0x5d1f] = 2
        struct.pack_into('<HH', rom, 0x638f, 0x23f6, 0x23f7)
        resources = {0: struct.pack('<HH', 0, 8),
                     1: struct.pack('<8H', 1, 2, 3, 4, *([0x400]*4))}
        back = bytes(MAP_BYTES)
        front = struct.pack('<H', 2)*4 + bytes(MAP_BYTES-8)
        # Reject offscreen, absent roadway, then a duplicate location.
        # The second valid placement reuses the first left-hand clone.
        with patch.object(art.RandomStream, 'choose',
                          side_effect=[383, 0, 0, 114, 30, 0, 3, 0, 3, 0, 1, 0]):
            result, pointers, clones = art.place_pickups(rom, resources, 1, 0, back, front,
                                                         bytes([1])*10)
        self.assertEqual(struct.unpack_from('<HH', result), (0x2802, 0x2800))
        self.assertEqual(result[4:], back[4:])
        self.assertEqual(struct.unpack_from('<HH', pointers), (0x2800, 0x2808))
        self.assertEqual(len(pointers), 600)
        self.assertEqual(struct.unpack('<8H', clones), (0x23f7, 2, 3, 4, 1, 0x23f6, 0x23f7, 0x23f6))
        self.assertEqual(resources[1][:8], struct.pack('<4H', 1,2,3,4))

    def test_window_order_and_partial_final_height(self):
        image = Image.new('RGBA', (512, 240))
        expected = hashlib.sha256()
        for n, (x,y) in enumerate([(0,0),(256,0),(0,224),(256,224)], 1):
            height = min(image.height-y, 224)
            pixel = (n, 0, 0, 255)
            image.paste(pixel, (x, y, x+256, y+height))
            expected.update(bytes(pixel)*(256*height))
        self.assertEqual(art._window_hash(image), expected.digest())


if __name__ == '__main__':
    unittest.main()
