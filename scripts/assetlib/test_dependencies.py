"""Synthetic regression tests for the cartridge dependency report."""
import json
import struct
import unittest

from .dependencies import counts, summarize, unpack_trace


class Footprint(unittest.TestCase):
    def setUp(self):
        self.catalog = dict(size=8, ranges=[
            dict(offset=0, length=2, kind='CPU instructions'),
            dict(offset=2, length=5, kind='unresolved'),
            dict(offset=7, length=1, kind='game tables'),
        ])
        self.stages = {'boot':bytes([1,0,0,2,0,0,0,4]), 'drive':bytes([1,2,0,6,32,0,128,0])}
        self.readers = struct.pack('<8I', 0, 0x808001, 0, 0x818001, 0, 0, 0, 0)
        self.evidence = [(4,6,'known camera table','test')]

    def test_consumer_and_stage_unions(self):
        result = summarize(self.catalog, self.stages, self.readers, self.evidence)
        self.assertEqual(result['observed']['unique'], 6)
        self.assertEqual(result['observed']['byConsumer']['cpuData'], 2)
        self.assertEqual(result['catalog']['CPU instructions']['unique'], 2)
        self.assertEqual(result['unresolved']['observed'], 3)
        self.assertEqual(result['unresolved']['unobserved'], 2)
        self.assertEqual(result['remaining']['total'], 3)
        self.assertEqual(result['remaining']['observed'], 2)
        self.assertEqual(result['remaining']['unobserved'], 1)
        self.assertEqual(result['identified'][0]['observed'], 1)
        row, = result['remaining']['regions']
        self.assertEqual(row['firstDataReaders'], {'818001':1})
        self.assertEqual(row['observedIntervals'], [[3,4],[6,7]])
        self.assertEqual(row['stages'], {'boot':1,'drive':2})
        self.assertEqual(row['consumers']['dma'], 1)
        self.assertEqual(row['consumers']['browser'], 1)
        self.assertEqual(counts(b'\0\0')['unique'], 0)

    def test_reject_stale_evidence_and_corruption(self):
        for evidence in [self.evidence*2, [(0,3,'crosses code','test')]]:
            with self.assertRaises(ValueError):
                summarize(self.catalog, self.stages, self.readers, evidence)
        with self.assertRaisesRegex(ValueError, 'first reader'):
            summarize(self.catalog, self.stages, bytes(32), [])
        self.catalog['ranges'][0]['length'] = 3
        with self.assertRaisesRegex(ValueError, 'partition'):
            summarize(self.catalog, self.stages, self.readers, [])

    def test_track_readers_only_count_pending_data(self):
        readers = struct.pack('<8I', 0, 0x928f4a, 0, 0x928e9d, 0, 0, 0, 0)
        result = summarize(self.catalog, self.stages, readers, self.evidence)
        track = result['trackReaderCandidates']
        self.assertEqual(track['background']['observed'], 0)
        self.assertEqual(track['foreground']['observedIntervals'], [[3,4]])
        self.assertEqual(track['foreground']['firstDataReaders'], {'928E9D':1})
        self.assertEqual(result['remaining']['observed'], 2)

    def test_trace_envelope(self):
        def make(stages):
            info = dict(version=1, cartridge='demo', stages=stages)
            return json.dumps(info).encode() + b'\n' + b''.join(self.stages.values()) + self.readers
        raw = make(list(self.stages))
        _, stages, readers = unpack_trace(raw,8,'demo')
        self.assertEqual(stages, self.stages)
        self.assertEqual(readers, self.readers)
        for bad in [raw[:-1], raw+b'0', make(['a','a']), b'no header']:
            with self.assertRaises(ValueError):
                unpack_trace(bad,8,'demo')
        with self.assertRaisesRegex(ValueError, 'mismatch'):
            unpack_trace(raw,8,'another revision')
