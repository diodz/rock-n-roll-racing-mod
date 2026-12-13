"""Run with python -m unittest scripts.assetlib.test_audio. No cartridge required."""
from array import array
import math
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from . import audio


class AudioTest(unittest.TestCase):
    def test_filter_and_end(self):
        # The predictor must use the previous block, even across a filter change.
        first = b'\x80' + bytes(7) + b'\x01'
        second = b'\x05' + bytes(8)
        pcm = audio.decode_brr(first + second)
        self.assertEqual(len(pcm), 32)
        self.assertEqual(list(pcm[15:18]), [256, 240, 224])
        for invalid in (first, second + first, second[:-1], b''):
            with self.assertRaises(ValueError):
                audio.decode_brr(invalid)

    def test_replacement(self):
        cache = audio.ROOT/'.cache'
        cache.mkdir(exist_ok=True)
        with TemporaryDirectory(dir=cache) as folder:
            path = Path(folder)/'test.wav'
            # Non-canonical encoding of silence tests byte-exact no-op import.
            source = (b'\x80' + bytes(8))*63 + b'\x81' + bytes(8)
            pcm = audio.decode_brr(source)
            audio._wave(path, audio.VOICE_RATE, 1, pcm)
            self.assertEqual(audio.encode_voice(path, source), source)
            tone = array('h', (int(22000*math.sin(n/6)) for n in range(len(pcm))))
            audio._wave(path, audio.VOICE_RATE, 1, tone)
            encoded = audio.encode_voice(path, source)
            rendered = audio.decode_brr(encoded)
            self.assertEqual(len(encoded), len(source))
            self.assertLess(sum((x-y)**2 for x, y in zip(tone, rendered)),
                            sum(x*x for x in tone)/100)
            for rate, channels, frames in ((44100, 1, 1024), (audio.VOICE_RATE, 2, 1024),
                                           (audio.VOICE_RATE, 1, 1023)):
                audio._wave(path, rate, channels, bytes(2*frames*channels))
                with self.assertRaises(ValueError):
                    audio.encode_voice(path, source)
