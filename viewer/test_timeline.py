import csv
import json
import unittest
from pathlib import Path

from stage_timeline import build_timeline


DOCS = Path(__file__).resolve().parents[1] / 'docs'


def rows(table):
    with (DOCS / 'catalog/tables' / (table + '.csv')).open(encoding='utf-8-sig', newline='') as f:
        return list(csv.DictReader(f))


class TimelineTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.timeline = build_timeline(DOCS)

    def test_complete_protocol_for_every_pair(self):
        trials = rows('trials')
        self.assertEqual(set(self.timeline), {r['dyad_id'] for r in trials})
        for pair, entry in self.timeline.items():
            phases = [p for p in entry['phases'] if '/attempt-' not in p.get('replay', '')]
            self.assertEqual(len(phases), 21, pair)
            self.assertEqual([phases[i]['id'] for i in [0, 1, 2, 3, 4, 8, 9, 13, 14, 18, 19, 20]],
                             [pair + '/' + name for name in ['eyegazepre', *[f'rs{i}' for i in range(10)], 'eyegazepost']])
            self.assertCountEqual([phases[i]['id'] for i in [5, 6, 7, 10, 11, 12, 15, 16, 17]],
                                  [r['trial_id'] for r in trials if r['dyad_id'] == pair])
        self.assertEqual(self.timeline['007-008']['order'], 'unverified')
        self.assertEqual(self.timeline['009-010']['order'], 'schedule')
        self.assertEqual(self.timeline['017-018']['order'], 'camera')

    def test_each_replay_uses_its_own_condition_markers(self):
        clocks = {r['replay_id']: r for r in rows('replay-clocks')}
        eeg = json.loads((DOCS / 'assets/study/eeg/index.json').read_text())['replays']
        phases = [p for entry in self.timeline.values() for p in entry['phases'] if 'replay' in p]
        self.assertCountEqual([p['replay'] for p in phases], clocks.keys())
        for p in phases:
            key = p['replay']
            self.assertEqual(p['id'], key.split('/attempt-')[0])
            self.assertEqual(p['basis'], clocks[key]['condition_timing_basis'])
            for edge in ['start', 'end']:
                self.assertEqual(p[edge], float(clocks[key][f'source_condition_{edge}_s']))
                if key in eeg:
                    self.assertAlmostEqual(p[edge], eeg[key]['cameraAtReplayZero'] +
                                           eeg[key]['condition' + edge.title()], places=5)

    def test_no_invented_times_or_replays(self):
        archived = {r['interval_id']: r for r in rows('historical-intervals')}
        for pair, entry in self.timeline.items():
            for p in entry['phases']:
                if p['basis'] in ('conflict', 'unknown'):
                    self.assertFalse({'start', 'end', 'duration', 'replay'} & p.keys())
                if p['basis'] == 'historical':
                    self.assertNotIn('replay', p)
                    for key in p['intervals']:
                        r = archived[key]
                        self.assertEqual(pair + '/' + r['block_label'], p['id'])
                        self.assertEqual(pair, r['dyad'])
                        self.assertTrue(r['label_version_status'].startswith('no_competing'))
                        self.assertLess(abs(float(r['duration_s']) - p['duration']), .01)
        phases = {p['id']: p for p in self.timeline['017-018']['phases']}
        self.assertEqual(phases['017-018/rs7']['basis'], 'conflict')
        self.assertEqual(phases['017-018/rs0']['basis'], 'historical')
        self.assertEqual(self.timeline['005-006']['phases'][0]['basis'], 'unknown')
        # A purported post-task gaze comes before RS0 and RS1 in both clocks.
        pair = self.timeline['081-082']['phases']
        self.assertEqual([pair[i]['basis'] for i in [1, 2, 20]], ['conflict'] * 3)

    def test_published_map_is_current(self):
        self.assertEqual(json.loads((DOCS / 'assets/study/timeline.json').read_text()), self.timeline)
