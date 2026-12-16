"""Rebuild the experiment timeline from the site's released tables and replay index."""

import csv
import json
from collections import defaultdict
from math import isfinite
from pathlib import Path
from runpy import run_path


def read_table(path):
    with path.open(encoding='utf-8-sig', newline='') as f:
        return list(csv.DictReader(f))


def historical_phase(key, rows, signals, trials):
    if not rows:
        return dict(id=key, basis='unknown')
    # Edited tables can relabel a movement as rest. Compare endpoints only on
    # the same XDF clock. Across clocks compare durations, never timestamps.
    durations = [float(r['duration_s']) for r in rows]
    conflict = max(durations) - min(durations) > .01
    bounds = {}
    for row in rows:
        source = row['xdf_sha256']
        start, end = float(row['start_recorded_lsl_s']), float(row['stop_recorded_lsl_s'])
        a, b = bounds.setdefault(source, (start, end))
        if (row['label_version_status'] != 'no_competing_label_at_these_markers_in_linked_tables'
                or not source or not start < end or max(abs(a - start), abs(b - end)) > .01
                or any(r['xdf_sha256'] == source and r['lsl_start_s'] and r['lsl_stop_s']
                       and float(r['lsl_start_s']) < end and float(r['lsl_stop_s']) > start for r in trials)):
            conflict = True
    intervals = [r['interval_id'] for r in rows]
    if conflict:
        return dict(id=key, basis='conflict', intervals=intervals)
    people = sorted({who for i in intervals for who in signals[i]})
    if not set(people).issubset(key.split('/')[0].split('-')):
        raise ValueError(f'EEG participant mismatch for {key}')
    return dict(id=key, basis='historical', duration=durations[0], intervals=intervals, eeg=people)


def check_sequence(phases, history, trials):
    """Screen for impossible order on each source clock, without mixing stations."""
    events = defaultdict(list)
    for i, phase in enumerate(phases):
        if phase['basis'] == 'historical':
            for r in history[phase['id']]:
                events[r['xdf_sha256']].append((i, float(r['start_recorded_lsl_s']), float(r['stop_recorded_lsl_s'])))
        elif phase['id'] in trials and '/attempt-' not in phase.get('replay', ''):
            r = trials[phase['id']]
            if r['xdf_sha256'] and r['lsl_start_s'] and r['lsl_stop_s']:
                events[r['xdf_sha256']].append((i, float(r['lsl_start_s']), float(r['lsl_stop_s'])))
    disputed = set()
    for sequence in events.values():
        for i, _, stop in sequence:
            for j, start, _ in sequence:
                if i < j and stop > start:
                    disputed.update((i, j))
    for i in disputed:
        p = phases[i]
        if p['basis'] == 'historical':
            phases[i] = dict(id=p['id'], basis='conflict', intervals=p['intervals'])


def task_phase(row, take, clocks):
    key = row['trial_id']
    if take:
        replay = take['key']
        clock = clocks[replay]
        if replay.split('/attempt-')[0] != key:
            raise ValueError(f'Replay assigned to the wrong trial: {replay}')
        # A reviewed stop, an excerpt and an interrupted attempt each retain
        # their own release clock. Never substitute the nominal trial window.
        phase = dict(id=key, replay=replay, basis=clock['condition_timing_basis'],
                     start=float(clock['source_condition_start_s']), end=float(clock['source_condition_end_s']))
    elif row['camera_start_s'] and row['camera_stop_s']:
        native = row['camera_window_status'] == 'native_keyboard_and_camera'
        phase = dict(id=key, basis='native_start_stop' if native else 'visual_start_stop',
                     start=float(row['camera_start_s']), end=float(row['camera_stop_s']))
    else:
        return dict(id=key, basis='unknown')
    if not isfinite(phase['end'] - phase['start']) or phase['end'] <= phase['start']:
        raise ValueError(f'Invalid movement window for {key}')
    return phase


def build_timeline(docs):
    tables = docs / 'catalog/tables'
    library = json.loads((docs / 'assets/study/replay-library/index.json').read_text(encoding='utf-8'))['dyads']
    trials = {r['trial_id']: r for r in read_table(tables / 'trials.csv')}
    clocks = {r['replay_id']: r for r in read_table(tables / 'replay-clocks.csv')}
    historical, signals = defaultdict(list), defaultdict(set)
    for r in read_table(tables / 'historical-intervals.csv'):
        if r['condition_as_labeled'] in ('resting_state', 'eye_gaze'):
            historical[r['dyad'] + '/' + r['block_label']].append(r)
    for r in read_table(tables / 'interval-signal-coverage.csv'):
        if r['modality'] == 'eeg' and int(r['samples_observed_in_interval']) > 0:
            signals[r['interval_id']].add(r['participant'])
    pairs = {r['dyad_id']: {'takes': []} for r in trials.values()}
    order_trials = run_path(str(Path(__file__).with_name('stage-replay-library.py')))['add_trial_order']
    order_trials(pairs, trials, tables / 'questionnaire-ratings.csv')
    timeline = {}
    for pair, entry in pairs.items():
        rows = [r for r in trials.values() if r['dyad_id'] == pair]
        released = library.get(pair, {})
        if released and released.get('trialOrder') != entry.get('trialOrder'):
            raise ValueError(f'Replay order disagrees with catalogue for {pair}')
        if 'trialOrder' not in entry:
            source = 'unverified'
        elif entry.get('plannedOrder'):
            source = 'schedule'
        elif all(r['camera_sha256'] and r['camera_start_s'] for r in rows) and len({r['camera_sha256'] for r in rows}) == 1:
            source = 'camera'
        else:
            source = 'xdf'
        order = entry.get('trialOrder', [r['trial_id'] for r in rows])
        expected = {f'{pair}/{v}_{t}' for v in ('1pp', '3pp', 'control')
                    for t in ('leader', 'follower', 'freeflow')}
        if len(order) != 9 or set(order) != expected:
            raise ValueError(f'Incomplete task map for {pair}')

        def rest(name):
            key = pair + '/' + name
            return historical_phase(key, historical[key], signals, rows)

        phases = [rest('eyegazepre'), *[rest(f'rs{i}') for i in range(4)]]
        for index, trial in enumerate(order):
            matches = [t for t in released.get('takes', []) if t['trial'] == trial]
            matches.sort(key=lambda t: t['extent'] != 'interrupted')
            phases.extend(task_phase(trials[trial], take, clocks) for take in matches or [None])
            if index % 3 == 2:
                first = 4 + 2 * (index // 3)
                phases.extend([rest(f'rs{first}'), rest(f'rs{first + 1}')])
        phases.append(rest('eyegazepost'))
        check_sequence(phases, historical, trials)
        timeline[pair] = dict(order=source, phases=phases)
    mapped = [p['replay'] for entry in timeline.values() for p in entry['phases'] if 'replay' in p]
    if sorted(mapped) != sorted(k for k in clocks if k in trials or '/attempt-' in k):
        raise ValueError('Every released replay must be mapped exactly once')
    return timeline


if __name__ == '__main__':
    docs = Path(__file__).resolve().parents[1] / 'docs'
    data = build_timeline(docs)
    (docs / 'assets/study/timeline.json').write_text(
        json.dumps(data, separators=(',', ':')) + '\n', encoding='utf-8', newline='\n')
    print(f'Mapped {len(data)} pairs')
