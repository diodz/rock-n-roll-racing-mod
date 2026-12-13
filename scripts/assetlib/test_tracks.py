"""Run with python -m unittest scripts.assetlib.test_tracks. No cartridge required."""
import struct
import unittest

from .tracks import (_collision, _demo, _elevation, _layout, _objects, _respawn,
                     _runtime_cell, _tile_reader, _trigger, encode_track)


class TrackTest(unittest.TestCase):
    def test_lap_only_override(self):
        original = bytes(range(256))*4 + bytes(0xc0) + bytes([0, 3, 4, 255]) + bytes(12) + bytes([1, 2, 4, 5])
        layout = _layout(original)
        self.assertEqual(layout['checkpoints'], [0, 3, 4])
        self.assertEqual(layout['cells'][63]['bytes'], list(range(240, 256)))
        self.assertEqual(encode_track(layout, original), original)
        for laps in (1, 9):
            encoded = encode_track(dict(layout, laps=laps), original)
            self.assertEqual(encoded, original[:-2] + bytes([laps, 5]))
        for laps in (0, 10, True, '4', 4.0):
            with self.assertRaises(ValueError):
                encode_track(dict(layout, laps=laps), original)
        layout['cells'][63]['bytes'][0] = 0
        with self.assertRaises(ValueError):
            encode_track(layout, original)

    def test_demo(self):
        stream = struct.pack('<HHHH', 0x8000, 35, 0, 65535)
        data = struct.pack('<4H', 8, 16, 24, 0) + stream*3
        rom = bytes(0x9708b) + bytes([12])
        demo = _demo(rom, data, 0)
        self.assertEqual(demo['track'], 12)
        self.assertEqual([s['ticks'] for s in demo['controllers']], [35]*3)
        with self.assertRaises(ValueError):
            _demo(rom, data[:-4], 0)

    def test_tile_attributes(self):
        # The top left pixel is index 5. Flipping both axes and selecting
        # palette row 3 should move it, while all transparent pixels stay 0.
        plane = bytes([128]) + bytes(15)
        read = _tile_reader(plane*2, 4)
        self.assertEqual(read(0).tobytes(), bytes([5]) + bytes(63))
        self.assertEqual(read(0xcc00).tobytes(), bytes(63) + bytes([53]))

    def test_setup_and_respawn(self):
        rom = bytearray(0x4000)
        rom[0x19c9+4] = 28
        struct.pack_into('<h', rom, 0x37b0+2*9, 167)
        struct.pack_into('<h', rom, 0x3830+2*9, -120)
        for before, after in [(2,23), (3,23), (6,4), (7,5)]:
            raw = bytes([before]) + bytes(15)
            cell = _runtime_cell(raw, 7)
            self.assertEqual(cell[0], after)
            self.assertIsNone(_respawn(rom, 9, cell, 10))
        cell = bytes([4])+bytes(15)
        self.assertEqual(_respawn(rom, 9, cell, 10), dict(x=167,y=-120,heading=28))
        self.assertIsNone(_respawn(rom, 9, cell[:14]+bytes([1,3]), 10))

    def test_effect_and_elevation(self):
        rom = bytearray(0xd000)
        rom[0x1d7c+4] = 16
        rom[0xc4fd+2] = 1
        for i, n in enumerate([10,100,20,60]):
            rom[0xc504+6*i+1] = n
        struct.pack_into('<H',rom,0xc3f6+14,0xc46b)
        cell = _runtime_cell([4,0,3,1,2,3,4,2,1,0,0,0,0,0,2,1], 7)
        self.assertEqual(_trigger(rom,cell),dict(slot=2,effect=7,handler='81:C46B',u=[10,100],v=[20,60]))
        self.assertEqual(_elevation(rom,cell)['samples'],[8,16,24,32,16,8,0])

    def test_collision_boundaries(self):
        self.assertEqual([_collision(4).getpixel((63,v)) for v in (19,20,153,154)], [2,1,1,2])
        self.assertEqual([_collision(22).getpixel((u,63)) for u in (19,20,153,154)], [2,1,1,2])
        self.assertEqual([_collision(8).getpixel((u,191)) for u in (18,19,153,154,176)], [2,1,1,2,3])
        self.assertEqual(_collision(23).getextrema(), (0,0))

    def test_objects(self):
        pair = struct.pack('<HH',0x23fa,0x23fb)
        self.assertEqual(list(_objects(bytes(770)+pair)),
                         [dict(tileX=1,tileY=1,tiles=[1018,1019],effect='cash')])
        with self.assertRaises(ValueError):
            list(_objects(pair[:2]+bytes(2)))
