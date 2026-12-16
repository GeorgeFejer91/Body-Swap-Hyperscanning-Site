"""Package the published numerical EEG archives for the browser replay clock.

Run with Python 3.14, NumPy and SciPy. Only checksum-matched public assets
are inputs. The output is a display derivative, with gaps encoded as -128.
"""
import argparse
import csv
import gzip
import hashlib
import io
import json
import subprocess
import tarfile
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from scipy import signal

DOCS = Path(__file__).resolve().parents[1] / 'docs'
STUDY = DOCS / 'assets/study'
CHANNELS = 'Fp1 Fp2 F3 F4 C3 C4 P3 P4 O1 O2 F7 F8 T7 T8 P7 P8 Fz Cz Pz M1 M2 AFz CPz POz'.split()
RATE = 125


def rows(name):
    with (DOCS / 'catalog/tables' / (name + '.csv')).open(encoding='utf-8-sig', newline='') as stream:
        return list(csv.DictReader(stream))


def clock_for(windows, trial, participant, camera):
    match = [r for r in windows if r['participant_id'] == participant and r['camera_sha256'] == camera]
    exact = [r for r in match if r['trial_id'] == trial]
    if len(exact) == 1:
        return exact[0]
    # The excerpt with a visually reviewed stop has no trial-window row.
    # Require the same signal and clock on every witness for that camera.
    fields = ['xdf_sha256', 'stream_id', 'offset_s', 'reference_event_lsl_s', 'drift_ppm']
    if not exact and len({tuple(r[f] for f in fields) for r in match}) == 1:
        return match[0]
    raise ValueError(f'No unique camera clock for {trial} / {participant}')


def sample_times(start, end, duration):
    return np.arange(np.ceil(max(0, start) * RATE), np.floor(min(duration, end) * RATE) + 1) / RATE


def bandpass(rate):
    return signal.butter(4, [1, 40], 'bandpass', fs=rate, output='sos')


def match_clock(time, cz, trace):
    """Use the replay's dejittered timestamps only for the same sequence of samples."""
    target = np.asarray(trace['values'], dtype=float)
    if not np.all(np.isfinite(target)) or not target.std():
        return None
    expected = np.asarray(trace['times'])
    rate = round(1 / np.median(np.diff(expected)))
    candidates = np.flatnonzero(np.abs(time - expected[0]) <= .05)
    if not len(candidates):
        return None
    lo = max(0, candidates[0] - rate * 3)
    hi = min(len(time), candidates[-1] + len(target) + rate * 3)
    filtered = signal.sosfiltfilt(bandpass(rate), np.nan_to_num(cz[lo:hi]))
    pattern = target - target.mean()
    dots = signal.correlate(filtered, pattern, mode='valid', method='fft')
    candidates = candidates[candidates + len(target) <= hi]
    if not len(candidates):
        return None
    first = candidates[np.argmax(dots[candidates - lo])]
    stop = first + len(target)
    dt = np.diff(time[first:stop])
    if (np.max(np.abs(time[first:stop] - expected)) > .05 or
            np.any((dt <= 0) | (dt > 1.5 / rate)) or
            not np.corrcoef(filtered[first-lo:stop-lo], target)[0, 1] > .99):
        return None
    # Keep padding for the filter, with the same offsets at either edge.
    adjusted = time.copy()
    adjusted[:first] += expected[0] - time[first]
    adjusted[first:stop] = expected
    adjusted[stop:] += expected[-1] - time[stop-1]
    return adjusted


def sample_channels(time, values, trace, grid, names=CHANNELS):
    """Filter contiguous runs separately. Never interpolate across a recording gap."""
    select = np.flatnonzero((time >= grid[0] - 3) & (time <= grid[-1] + 3))
    if not len(select):
        raise ValueError('No samples in the selected window')
    t = time[select]
    x = values[select]
    dt = np.diff(t)
    rate = round(1 / np.median(dt))
    sos = bandpass(rate)
    out = np.full((len(CHANNELS), len(grid)), -128, dtype=np.int8)
    cz = np.full(len(grid), np.nan)
    breaks = (dt <= 0) | (dt > 1.5 / rate) | (np.diff(select) != 1)
    for i, samples in enumerate(x.T):
        valid = np.isfinite(samples)
        cuts = np.flatnonzero(breaks | ~valid[:-1] | ~valid[1:]) + 1
        for run in np.split(np.arange(len(t)), cuts):
            if len(run) <= 27 or not valid[run[0]]:
                continue
            left, right = np.searchsorted(grid, [t[run[0]], t[run[-1]]], side='left')
            if right < len(grid) and grid[right] <= t[run[-1]]:
                right += 1
            if left >= right:
                continue
            y = signal.sosfiltfilt(sos, samples[run])
            part = np.interp(grid[left:right], t[run], y)
            if names[i] == 'Cz':
                cz[left:right] = part
            out[i, left:right] = np.rint(part * 4).clip(-127, 127).astype(np.int8)

    if trace is None:
        if not np.any(np.isfinite(cz)):
            raise ValueError('Missing Cz within the recorded sample window')
        return out, bool(np.nanstd(cz) < .001)
    # Independent clock and seat check against the older single-channel preview.
    # Its historical gain differs from native Smarting microvolts.
    old = np.interp(grid, trace['times'], np.array(trace['values'], dtype=float), left=np.nan, right=np.nan)
    keep = np.isfinite(cz) & np.isfinite(old)
    if keep.sum() < 30:
        raise ValueError('Too little overlapping Cz for clock verification')
    if np.ptp(old[keep]) == 0 and np.ptp(cz[keep]) < .001:
        return out, None
    correlation = np.corrcoef(cz[keep], old[keep])[0, 1]
    return out, float(correlation)


def condition_channels(window, start, duration, stamps, values, names):
    """Anchor a full condition to its published first and last camera samples."""
    lo, hi = int(window['first_sample_index']), int(window['exclusive_stop_index'])
    if not 0 <= lo < hi <= len(stamps):
        raise ValueError('Invalid EEG sample range')
    t = stamps[lo:hi]
    drift = (t - float(window['reference_event_lsl_s'])) * float(window['drift_ppm']) / 1e6
    camera = t + float(window['offset_s']) + drift
    ends = [float(window[k]) for k in ('first_sample_camera_s', 'last_sample_camera_s')]
    if not np.allclose(camera[[0, -1]], ends, rtol=0, atol=.00001):
        raise ValueError('EEG clock does not match the published sample range')
    return sample_channels(camera - start, values[lo:hi], None, sample_times(0, duration, duration), names)


def build_conditions(cache, output):
    """Stage full marker windows from the public archive, including trials without a legacy replay."""
    trials = {r['trial_id']: r for r in rows('trials')}
    signals = {(r['xdf_sha256'], r['stream_id']): r for r in rows('signal-files')}
    jobs = defaultdict(list)
    entries, chunks = {}, defaultdict(dict)
    for window in rows('trial-eeg-windows'):
        if window['sample_index_state'] != 'contiguous':
            continue
        key = window['trial_id']
        trial = trials[key]
        if (window['camera_sha256'] != trial['camera_sha256'] or
                window['native_interval_id'] != trial['native_interval_id'] or
                any(abs(float(window[k]) - float(trial[k])) > .00001 for k in ('camera_start_s', 'camera_stop_s'))):
            raise ValueError(f'Unmatched interval for {key}')
        src = signals[window['xdf_sha256'], window['stream_id']]
        jobs[src['payload_path']].append((key, window, src))
    for path, raw in signal_files(cache, jobs):
        digest = hashlib.sha256(raw).hexdigest()
        with np.load(io.BytesIO(raw), allow_pickle=False) as data:
            names = data['channels'].tolist()
            stamps, values = data['lsl_offset_corrected_time_s'], data['values']
        if len(set(names)) != 24 or 'Cz' not in names or values.shape != (len(stamps), 24):
            raise ValueError('Unexpected EEG channel layout')
        for key, window, src in jobs[path]:
            if digest != src['sha256']:
                raise ValueError(f'Invalid numerical payload for {key}')
            odd, even = key.split('/')[0].split('-')
            side = {even: 'A', odd: 'B'}[window['participant_id']]
            start, end = [round(float(window[k]) * 30000) for k in ('camera_start_s', 'camera_stop_s')]
            entry = entries.setdefault(key, dict(camera=window['camera_sha256'], start=start, end=end,
                                                 interval=window['native_interval_id'], sources={}))
            if side in chunks[key] or (start, end) != (entry['start'], entry['end']):
                raise ValueError(f'Conflicting wearer or time for {key}')
            block, flat = condition_channels(window, start / 30000, (end - start) / 30000, stamps, values, names)
            chunks[key][side] = block.tobytes()
            entry['sources'][side] = dict(sha256=digest, channels=names, flatCz=flat, participant=window['participant_id'])
        print('Checked', len(jobs[path]), 'windows for', digest[:12], flush=True)
    output.mkdir(parents=True, exist_ok=True)
    for key, entry in entries.items():
        if set(entry['sources']) != chunks[key].keys():
            raise ValueError(f'Incomplete sources for {key}')
        block = b''.join(chunks[key][side] for side in sorted(chunks[key]))
        entry['sha256'] = hashlib.sha256(block).hexdigest()
        (output / (entry['sha256'] + '.bin.gz')).write_bytes(gzip.compress(block, mtime=0))
    if sum(len(e['sources']) for e in entries.values()) != sum(map(len, jobs.values())):
        raise ValueError('Incomplete release archive')
    (output / 'index.json').write_text(json.dumps(entries), encoding='utf8')


def check_asset(path, item):
    with path.open('rb') as stream:
        digest = hashlib.file_digest(stream, 'sha256').hexdigest()
    if path.stat().st_size != int(item['bytes']) or digest != item['sha256']:
        raise ValueError(f'Checksum mismatch for {path.name}')


def signal_files(cache, jobs):
    assets = {r['name']: r for r in json.loads((DOCS / 'catalog/published-downloads.json').read_text())['assets']}
    archives = defaultdict(set)
    for row in rows('download-file-map'):
        if row['payload_path'] in jobs:
            archives[row['asset']].add(row['payload_path'])

    def download(name):
        path = cache / name
        asset = assets[name]
        if not path.exists():
            url = 'https://github.com/GeorgeFejer91/Body-Swap-Hyperscanning-Site/releases/download/study-analysis-2026-12-09/' + name
            if url != asset['url']:
                raise ValueError('Unexpected public archive URL')
            subprocess.run(['curl', '-fsSL', '--retry', '4', '-o', str(path), url], check=True)
        check_asset(path, asset)
        return path

    with ThreadPoolExecutor(5) as pool:
        for path in pool.map(download, archives):
            with tarfile.open(path, 'r|zst') as tar:
                for file in tar:
                    if file.name in archives[path.name] and file.isfile():
                        yield file.name, tar.extractfile(file).read()


def attempt_time(stamps, raw, trace):
    # The interrupted 035-036 take is a different camera from its completed
    # counterpart. Match the released Cz sample sequence in the same XDF.
    # Never borrow the completed trial's camera offset.
    target = np.asarray(trace['values'], dtype=float)
    rate = round(1 / np.median(np.diff(stamps)))
    filtered = signal.sosfiltfilt(bandpass(rate), np.nan_to_num(raw))
    pattern = target - target.mean()
    dots = signal.correlate(filtered, pattern, mode='valid', method='fft')
    sums = np.cumsum(np.r_[0., filtered ** 2])
    norm = np.sqrt(np.maximum(0, sums[len(pattern):] - sums[:-len(pattern)])) * np.linalg.norm(pattern)
    scores = dots / np.maximum(norm, 1e-10)
    hits = np.flatnonzero(scores > .98)
    if not len(hits) or hits[-1] - hits[0] > 4:
        raise ValueError('No unique Cz match for the interrupted attempt')
    return stamps - stamps[scores.argmax()] + trace['times'][0]


def build(cache, output, pairs):
    windows = rows('trial-eeg-windows')
    clocks = {row['replay_id']: row for row in rows('replay-clocks')}
    files = {row['replay_id']: row for row in rows('replay-files')}
    signals = {(r['xdf_sha256'], r['stream_id']): r for r in rows('signal-files')}
    library = STUDY / 'replay-library'
    dyads = json.loads((library / 'index.json').read_text(encoding='utf8'))['dyads']
    jobs = defaultdict(list)
    entries = {}
    chunks = defaultdict(dict)
    for pair, dyad in dyads.items():
        if pairs and pair not in pairs:
            continue
        people = dyad['participants']
        for take in dyad['takes']:
            if not take['views']:
                continue
            key, trial = take['key'], take['trial']
            file, clock = files[key], clocks[key]
            camera = clock['source_camera_sha256']
            path = library / (key + '.json.gz')
            check_asset(path, file)
            with gzip.open(path) as stream:
                replay = json.load(stream)
            eeg = replay['eeg']
            zero = float(clock['source_camera_at_replay_zero_s'])
            start = float(clock['source_condition_start_s']) - zero
            end = float(clock['source_condition_end_s']) - zero
            duration = float(clock['replay_display_end_s'])
            if (file['trial_id'] != trial or camera != file['source_camera_sha256'] or
                    replay['participants'] != people or replay['title'] != trial or
                    take['condition'] != replay['condition'] or eeg['condition'] != take['condition'] or
                    replay['reference']['sha256'] != eeg['referenceSha256'] or
                    max(abs(start - eeg['conditionStart']), abs(end - eeg['conditionEnd']),
                        abs(duration - eeg['videoDuration'])) > .00001):
                raise ValueError(f'Inconsistent replay clock or assignment for {key}')
            entry = entries[key] = dict(key=key, trial=trial, condition=take['condition'],
                referenceSha256=eeg['referenceSha256'], replaySha256=file['sha256'],
                cameraSha256=camera, cameraAtReplayZero=zero, nativeIntervalId=file['native_interval_id'] or None,
                basis=clock['condition_timing_basis'], conditionStart=start, conditionEnd=end,
                videoDuration=duration, participants=people, wearers=[], sources={})
            for trace in eeg['traces']:
                if not trace['times']:
                    continue
                side = trace['wearer']
                who = people[side]
                entry['wearers'].append(side)
                if key == '035-036/1pp_freeflow/attempt-69':
                    w = next(r for r in windows if r['participant_id'] == who and r['trial_id'] == trial)
                    if not file['native_interval_id'].startswith(w['xdf_sha256'][:14] + ':'):
                        raise ValueError('Attempt source mismatch')
                    w = dict(w, offset_s=None)
                else:
                    w = clock_for(windows, trial, who, camera)
                    if take['extent'] != 'interrupted' and w['trial_id'] == trial and (
                            w['native_interval_id'] != file['native_interval_id'] or
                            abs(float(w['camera_start_s']) - zero - start) > .001 or
                            abs(float(w['camera_stop_s']) - zero - end) > .001):
                        raise ValueError(f'Incorrect marker assignment for {key}')
                src = signals[w['xdf_sha256'], w['stream_id']]
                jobs[src['payload_path']].append((key, side, w, src, trace))
            if len(entry['wearers']) != take['views']:
                raise ValueError(f'Incorrect wearer count for {key}')
            del replay

    for payload, raw in signal_files(cache, jobs):
        checksum = hashlib.sha256(raw).hexdigest()
        with np.load(io.BytesIO(raw), allow_pickle=False) as data:
            names = data['channels'].tolist()
            if len(names) != 24 or len(set(names)) != 24 or 'Cz' not in names:
                raise ValueError(f'Unexpected channel names {names}')
            stamps = data['lsl_offset_corrected_time_s']
            values = data['values']
            if values.shape != (len(stamps), len(names)):
                raise ValueError('Signal shape does not match the sample clock')
        for key, side, w, src, trace in jobs[payload]:
            if src['sha256'] != checksum:
                raise ValueError(f'Invalid numerical payload for {key}')
            entry = entries[key]
            grid = sample_times(entry['conditionStart'], entry['conditionEnd'], entry['videoDuration'])
            if w['offset_s'] is None:
                time = attempt_time(stamps, values[:, names.index('Cz')], trace)
                alignment = 'matched_cz'
            else:
                drift = (stamps - float(w['reference_event_lsl_s'])) * float(w['drift_ppm']) / 1e6
                time = stamps + float(w['offset_s']) + drift - entry['cameraAtReplayZero']
                alignment = 'camera_clock'
                matched = match_clock(time, values[:, names.index('Cz')], trace)
                if matched is not None:
                    alignment = 'camera_clock_matched_rows'
                    time = matched
            block, score = sample_channels(time, values, trace, grid, names)
            print(key, side, alignment, 'flat Cz' if score is None else f'Cz r={score:.4f}', flush=True)
            entry['sources'][side] = dict(sha256=checksum, stream=w['stream_id'],
                alignment=alignment, czCorrelation=None if score is None else round(score, 5))
            if names != CHANNELS:
                entry['sources'][side]['channels'] = names
            chunks[key][side] = block.tobytes()
        del values, stamps
    output.mkdir(parents=True, exist_ok=True)
    for key, entry in entries.items():
        data = b''.join(chunks[key][side] for side in entry['wearers'])
        entry['sha256'] = hashlib.sha256(data).hexdigest()
        (output / (entry['sha256'] + '.bin.gz')).write_bytes(gzip.compress(data, compresslevel=6, mtime=0))
    manifest = dict(version=1, sampleRate=RATE, channels=CHANNELS, replays=entries)
    (output / 'index.json').write_text(json.dumps(manifest, separators=(',', ':'), allow_nan=False) + '\n', encoding='utf8')
    if not entries or any(s['czCorrelation'] is not None and s['czCorrelation'] < .9
                          for e in entries.values() for s in e['sources'].values()):
        raise ValueError('Inspect Cz agreement before publication')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('cache', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('pairs', nargs='*')
    parser.add_argument('--conditions', action='store_true')
    args = parser.parse_args()
    args.cache.mkdir(parents=True, exist_ok=True)
    if args.conditions:
        build_conditions(args.cache, args.output)
    else:
        build(args.cache, args.output, args.pairs)
