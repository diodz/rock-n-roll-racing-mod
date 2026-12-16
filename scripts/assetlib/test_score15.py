"""Run python -m unittest scripts.assetlib.test_score15 from the repository root."""
import hashlib
import struct
import unittest

from . import audio, library
from .score15 import CONTROLS, Score, private_audio, report, sample_table, voice_table


def program(*values):
    """One synthetic effect. The last byte is the end of the valid bank."""
    image = bytearray(65536)
    image[0x152e], image[0x154e] = 0x8e, 0x15
    image[0x158e:0x158e+len(values)] = bytes(values)
    score = Score(image, 256, 0x18e+len(values))
    score.effect(0)
    return score


class Decoder(unittest.TestCase):
    def test_count_call_duration_and_legato(self):
        # Repeat 2 x (call a two-note phrase), then one 256-tick rest.
        score = program(0x86, 3, 0x84, 2, 0x82, 0x9b, 0x15, 0x85, 0x86, 0, 0, 0, 0x80,
                        0x89, 2, 0x88, 0xff, 0x9e, 40, 0x9f, 45, 0x83)
        events = []
        score.note = lambda *event: events.append(event)
        score.run(268)
        self.assertEqual([t for t, *_ in events], [0, 3, 6, 9, 12])
        self.assertEqual([e[5] for e in events], [39, 44, 39, 44, 0])
        self.assertEqual([e[7] for e in events], [1, 0, 1, 0, 0])
        self.assertTrue(score.voices[7])
        score.run(1)
        self.assertFalse(any(score.voices))

    def test_latches_and_voice_end(self):
        score = program(0xa9, 13, 0xa6, 13, 0xb9, 0, 2, 0xb8)
        score.command(12, 30)
        score.run(2)
        self.assertEqual(score.notes, 0)
        score.command(11, 13)
        score.run(3)
        self.assertEqual(score.notes, 1)
        self.assertEqual(score.flags, 0)
        self.assertTrue(score.voices[7])
        score.stream_done = True
        score.run(1)
        self.assertFalse(any(score.voices))
        self.assertFalse(score.stream_done)

    def test_zero_parameter_is_rest(self):
        score = program(0xb9, 0, 1, 0xb9, 1, 1, 0x80)
        score.image[0x1192] = 5
        notes = []
        score.note = lambda *event: notes.append((event[2], event[7]))
        score.command(12, 0)
        score.run(3)
        self.assertEqual(notes, [(0, 0), (5, 1)])
        for invalid in ((1, 2), (2, 32), (11, 64), (12, 128), (13, -1), (13, 256)):
            with self.assertRaises(ValueError):
                score.command(*invalid)

    def test_slot_allocation(self):
        score = program(0x80)
        image = score.image
        for i in range(1, 12):
            image[0x152e+i], image[0x154e+i] = 0x8e, 0x15
        self.assertEqual(score.effect(0), 7)
        image[0x156e] = 0x80 | 40
        self.assertEqual(score.effect(0), 6)
        for i in range(1, 7):
            image[0x156e+i] = 3
            self.assertEqual(score.effect(i), 6-i)
        image[0x156e+7] = 2
        self.assertEqual(score.effect(7), 7)  # replace the original priority-zero slot
        self.assertIsNone(score.effect(8))
        image[0x156e+9] = 3
        self.assertEqual(score.effect(9), 7)
        image[0x156e+10] = 3
        self.assertEqual(score.effect(10), 0)

    def test_reject_corruption(self):
        for bad in ([0xff], [0x83], [0x85], [0x84, 2, 0x83], [20], [0xb3, 30],
                    [0x89, 38, 0x80], [0x81, 0x8e, 0x15], [0x81, 0x00, 0x20],
                    [0x82, 0x8e, 0x15], [0xa4, 0], [0xa4, 1, 0x00, 0x00],
                    [0xa9, 64], [0x8c, 2, 0x92, 0x15, 1], [0x97, 37],
                    [0xb5, 0], [0xb9, 17, 5], [87, 1]):
            with self.subTest(program=bad), self.assertRaises(ValueError):
                program(*bad).run(1)
        with self.assertRaises(ValueError):
            program(0x80).start_song()
        with self.assertRaises(ValueError):
            sample_table(bytes(65536), 65536)
        with self.assertRaises(ValueError):
            voice_table(bytes(0x23000))


@unittest.skipUnless(library.PACKAGE.is_file(), 'Private browser library unavailable')
class USScore(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = private_audio()
        cls.banks = audio._banks(cls.data)

    def test_complete_inventory(self):
        result = report(self.data)
        self.assertEqual(len(result['voices']), 40)
        self.assertEqual(len(result['samples']), 38)
        self.assertEqual(len(result['effects']), 32)
        self.assertEqual([s['loopTicks'] for s in result['music']], [12800, 8448, 11842, 5568, 6144])
        controlled = {c for s in result['music'] + result['effects'] for c in s['controls']}
        self.assertEqual(controlled, {name for name, _ in CONTROLS.values()})
        self.assertEqual(result['effects'][19]['children'], [20])
        self.assertEqual(result['effects'][27]['children'], [28])
        self.assertEqual(result['effects'][12]['samples'], [18, 19, 20, 21])

    def test_driver_trace(self):
        # Hash the independent driver's fetches and note events in the same
        # binary format as the captures described in docs/SCORE15.md.
        def compare(cases, ticks, counts, expected):
            digest = hashlib.sha256()
            nfetch = nnote = 0
            for bank, effect in cases:
                fetch, notes = bytearray(), bytearray()
                score = Score(audio._aram(self.data, self.banks, bank),
                              self.banks[bank]['source']['length'], self.banks[2]['source']['length'],
                              fetch=lambda *args: fetch.extend(struct.pack('<IBH', *args)),
                              note=lambda *args: notes.extend(struct.pack('<I7B', *args)))
                if effect is None:
                    score.start_song(first_voice=1)
                else:
                    if effect == 31:
                        score.command(12, 1)
                        score.command(13, 3)
                    score.effect(effect)
                score.run(ticks)
                self.assertEqual(score.pitch(40, 0), audio.VOICE_PITCH)
                self.assertEqual(score.pitch(69, 23), 6472)
                nfetch += len(fetch)//7
                nnote += len(notes)//11
                digest.update(fetch)
                digest.update(notes)
            self.assertEqual((nfetch, nnote), counts)
            self.assertEqual(digest.hexdigest(), expected)

        compare(((i, None) for i in range(3, 8)), 30101, (114097, 47753),
                '7e92fc42d0b888d7f200d0f6e38c5b89c5a436b9ea84ec29a3cea4bb3e46f25e')
        compare(((3, i) for i in range(32)), 601, (3636, 201),
                '4e78ed3583b8e7a40eade225fd2149c408d2e29a4bf98ce3804b8d250aee233b')

    def test_chained_and_parameter_effects(self):
        def effect(slot):
            score = Score(audio._aram(self.data, self.banks, 3), self.banks[3]['source']['length'],
                          self.banks[2]['source']['length'])
            score.effect(slot)
            score.run(30)
            return score

        for slot, bit in ((19, 11), (27, 13)):
            score = effect(slot)
            self.assertTrue(score.voices[6] and score.voices[7])
            score.command(11, bit)
            score.run(200)
            self.assertFalse(any(score.voices))
        motor = effect(31)
        self.assertTrue(motor.flags & (1 << 15))
        seen = []
        motor.control = lambda t, i, name, args: seen.append((name, args))
        motor.command(13, 3)
        motor.command(12, 20)
        motor.run(10)
        self.assertIn(('glide', (3,)), seen)
        self.assertEqual(motor.image[0x1842], 8)
        motor.command(2, 29)
        motor.run(60)
        self.assertFalse(any(motor.voices))
        stream = effect(0)
        self.assertTrue(stream.voices[7])
        stream.stream_done = True
        stream.run(1)
        self.assertFalse(any(stream.voices))
        branches = set()
        for seed in (0x1b09133a, 0x3a868315, 0x15dd6537):
            score = Score(audio._aram(self.data, self.banks, 3), self.banks[3]['source']['length'],
                          self.banks[2]['source']['length'])
            score.random = seed
            score.effect(10)
            score.run(1)
            branches.add(score.voices[7].pc)
            score.run(100)
            self.assertFalse(any(score.voices))
        self.assertEqual(len(branches), 3)
