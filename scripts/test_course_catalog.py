"""Run with python -m unittest scripts.test_course_catalog. No cartridge required."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from scripts import course_catalog as catalog


class CourseCatalogTest(unittest.TestCase):
    def setUp(self):
        self.course = json.loads((catalog.CONTENT / 'switchback-37.json').read_text(encoding='utf-8'))

    def test_reject_stock_ids_bad_arrays_and_unsafe_tokens(self):
        c = self.course
        for change in (
            {'id': 36}, {'id': 240}, {'id': 247}, {'id': 255}, {'id': 256},
            {'version': True}, {'laps': 3.0}, {'laps': 10},
            {'name': "Jack's"}, {'name': 'x"};'}, {'route': [0]*15}, {'route': [0]*65},
            {'route': ['1']*16}, {'checkpoints': [64]*15}, {'checkpoints': [0]*16},
            {'hills': [dict(cell=3, heights=[0]*6)]},
            {'hazards': [dict(cell=3, slot=4, effect=1)]},
            {'pickups': c['pickups']*4}, {'pickups': [dict(x=383, y=1, kind='cash')]},
            {'pickups': [dict(x=1, y=1, kind='cash};')]}, {'unknown': 1},
        ):
            with self.subTest(change=change), self.assertRaises(ValueError):
                catalog.validate(dict(c, **change))

    def test_duplicate_and_stable_order(self):
        with TemporaryDirectory() as tmp, patch.object(catalog, 'CONTENT', Path(tmp)):
            a, b = Path(tmp) / 'a.json', Path(tmp) / 'b.json'
            for path in (a, b):
                path.write_text(json.dumps(self.course), encoding='utf-8')
            with self.assertRaisesRegex(ValueError, 'duplicate course ID 37'):
                catalog.load_courses()
            a.write_text(json.dumps(dict(self.course, id=239)), encoding='utf-8')
            self.assertEqual([c['id'] for c in catalog.load_courses()], [37, 239])

    def test_geometry_and_placement(self):
        c = self.course
        route = c['route']
        for change in (
            {'route': route[:-1]},  # missing the last edge
            {'route': route[2:] + route[:2]},  # starts on a corner
            {'checkpoints': c['checkpoints'][::-1]},
            {'checkpoints': [route[0]] + c['checkpoints'][1:]},
            {'hills': [dict(cell=3, heights=[0, 1, 4, 4, 3, 2, 0])]},
            {'hazards': [dict(cell=3, slot=1, effect=1)]},  # hill already present
            {'pickups': [dict(x=x, y=1, kind='cash') for x in (10, 11)]},
        ):
            with self.subTest(change=change), self.assertRaises(ValueError):
                catalog.validate(dict(c, **change))

    def test_checked_in_registries_match_sources(self):
        with patch('sys.argv', ['course_catalog.py', '--check']):
            catalog.main()
