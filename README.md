# Body-Swap Hyperscanning Study

This repository hosts the public project website and approved, finished data
releases for the Body-Swap Hyperscanning Study. The private study workspace
holds the original data and runs the extraction and analysis pipelines.

- [Study website](https://georgefejer91.github.io/Body-Swap-Hyperscanning-Site/)
- [Data catalogue](https://georgefejer91.github.io/Body-Swap-Hyperscanning-Site/catalog/)
- [Data releases](https://github.com/GeorgeFejer91/Body-Swap-Hyperscanning-Site/releases)
- [Project context for AI agents](for-ai/README.md)

The website is served from `docs/` on `main`. The interactive homepage plays avatar motion alongside matched EEG and ECG. The original replay coverage CSV accounts for all 432 planned movement trials. The catalogue also includes the Blender previews.

## Blender previews

The [motion index](docs/assets/study/motion/index.json) adds 343 approved
display previews for 43 pairs. Together with the original library the player
covers 384 of 432 movement trials. The two interrupted attempts have separate
clocks. Use [the original player](https://georgefejer91.github.io/Body-Swap-Hyperscanning-Site/?archive=1)
or append `&archive=1` to a trial link to see an earlier replay. The original
release files and their checksums stay unchanged.

[Find previews with EEG and ECG](https://georgefejer91.github.io/Body-Swap-Hyperscanning-Site/catalog/?coverage=synchronized#trials).
Pair 093–094 has all nine tasks with EEG from both wearers and ECG from
participant 093. In [071–072 joint control](https://georgefejer91.github.io/Body-Swap-Hyperscanning-Site/?trial=071-072%2Fcontrol_freeflow)
both wearers have both signals. Missing or unsupported intervals stay blank.

These are estimated movements displayed on the shared seated avatars. The
hands use a fixed finger pose. Hidden movements, anatomical detail and eye
direction cannot be established from the preview. Technical transfer checks
do not establish full-take agreement with the original video. Source scenes,
footage and review records remain private.

The [decoder](viewer/blender-replay.mjs) verifies each uncompressed SHA-256,
trial key, wearer, frame count and duration. Frame onsets come from the sum of
the preceding picture holds in 30,000 ticks per second. The last picture stays
visible until the recorded end. Each of the 28 joint rotations is stored as
four local quaternion components scaled by 4096 and delta encoded. The three
camera views and the signal cursors use one elapsed time, including on seek.

- 289 previews include 24-channel EEG for 575 wearers. The sample time is
  `first + sample_index / 125` seconds. The `folder` field selects one of 119
  reused EEG files or 170 additional condition files from the
  [condition build](https://github.com/GeorgeFejer91/Body-Swap-Hyperscanning-Site/actions/runs/49890398976).
- 50 previews also include ECG, with two wearers in 28 and one in 22.
  For 16 existing previews, subtract `motion.clock.offset` from the archived
  ECG times after checking the exact replay, reference, duration and condition
  boundaries. For 34 additional trials, `motion.ecg` points to a file in
  `motion/ecg/` with the motion and EEG hashes and condition-relative times.
  These reuse the [published ECG timing supplement](https://github.com/GeorgeFejer91/Body-Swap-Hyperscanning-Site/releases/tag/study-ecg-2026-12-16).
  Waveform displays use held-out support only. Group ranges retain their
  recorded timestamps. Estimated camera and device clocks limit absolute timing.

Run `node viewer/check-blender-replays.mjs` to decode every asset against
the model. With `docs/` served locally, run
`node viewer/check-blender-playback.mjs http://127.0.0.1:8000/ /path/to/chrome`
to check condition switching, advancing, pausing and seeking across all
matched ECG previews.

To regenerate the model and the browser bundle after editing `viewer/`, run:

```sh
npm ci --prefix viewer
npm run build --prefix viewer
```

Serve `docs/` over HTTP to preview the homepage locally.

## Experiment timeline

The [phase map](docs/assets/study/timeline.json) covers all 48 pairs. Each
has 21 planned phases, including eye gazing before and after the tasks,
RS0–RS9 and nine movement trials. An interrupted attempt shares its
planned phase number with the completed trial and retains its own clock.
Select any box to inspect it. A phase with no replay hides the player.
Choose **Play next recording** to continue. Pairs marked **Map only** have
no playable recordings. Link to a phase with `?trial=017-018/rs0`.

The timeline shows the assigned protocol. The eye symbols describe the
instructions. Video and headset orientation alone cannot verify eye contact
or fixation. Task order comes from a common camera or recording clock where
available. A note identifies schedule order or an unverified arrangement.
The boxes have equal status regardless of their width. Stage duration can
exceed the duration of a published excerpt.

After updating the released tables or replay library, run
`python -B viewer/stage_timeline.py` and `python -B -m unittest discover -s viewer -p test_timeline.py`.
Movement times use source-camera seconds. The `replay` key links each clip
to its own row in [replay clocks](docs/catalog/tables/replay-clocks.csv).
For rest and gaze, `intervals` links to the [historical marker table](docs/catalog/tables/historical-intervals.csv).
The archived duration is withheld for competing labels, inconsistent times,
movement overlap or incompatible sequence on the same clock. An EEG ID in
the phase map indicates archived samples within an interval. Check
[signal coverage](docs/catalog/tables/interval-signal-coverage.csv) for gaps.

## EEG replay

Select a dyad and press **Play movement**. The timeline advances through
the available tasks in order, skipping phases without replays. Click a different
task to select it or click within the active task to seek. The center
view, the two participants' first-person views and their EEG share the
same clock. Swapping the camera feeds leaves the EEG with its wearer.

The [downloadable supplement](https://github.com/GeorgeFejer91/Body-Swap-Hyperscanning-Site/releases/tag/study-eeg-previews-2026-12-16)
includes 154 EEG previews. The [preview index](docs/assets/study/eeg/index.json) uses the exact replay
ID, including the attempt suffix. Each entry identifies the trial, viewing
condition, source camera, clip, wearers and signal files. `conditionStart`
and `conditionEnd` are seconds relative to the replay. Add
`cameraAtReplayZero` to recover source-camera seconds. The annotation
`native_start_visual_stop` distinguishes a visually reviewed stop from
two recorded markers. An excerpt can begin or end inside a condition.
Only the intersection with the displayed recording contains EEG.

Each `<sha256>.bin.gz` file contains signed 8-bit values after decompression.
The filename is the SHA-256 of those decompressed bytes. Read the data in
`wearers` order, then by channel, then by sample. Each wearer's
`sources[seat].channels` overrides the index channel list when present.
The sample grid runs from `ceil(max(0, conditionStart) * 125)` through
`floor(min(videoDuration, conditionEnd) * 125)`, inclusive. Divide grid
indices by 125 for replay seconds. A value of −128 marks missing data.
Divide other values by four for µV. The display uses a 1–40 Hz bandpass,
125 samples per second and ±25 µV rows. Values saturate at ±31.75 µV in
the preview files. For quantitative analysis, use the full numerical
arrays and clocks in the [study release](https://github.com/GeorgeFejer91/Body-Swap-Hyperscanning-Site/releases/tag/study-analysis-2026-12-09).

The [packager](viewer/stage_eeg_previews.py) checks the released archive,
signal and replay hashes. It joins wearer-specific camera clocks to
recorded samples and compares the filtered Cz waveform before display
quantization. Where the same sample sequence matches within 50 ms, the
preview uses the original replay's dejittered timestamps. A flat Cz
has no correlation score. The interrupted 035–036 joint-action attempt
has a separate camera. Its timing uses a unique Cz sequence match in the
identified signal recording. Gaps remain blank. If the multichannel file
cannot be verified, the browser identifies the embedded Cz-only fallback.

Run **Build EEG previews** in GitHub Actions or use Python 3.14 with NumPy
and SciPy to regenerate the previews from the public release. Review the
result against the marker tables before replacing the site's EEG directory.

```sh
python -m unittest discover -s viewer -p test_eeg_previews.py
python viewer/stage_eeg_previews.py /path/to/archives /path/to/output
```

## ECG replay

The ECG panels sit under the corresponding wearers' EEG and use the same
replay cursor. A continuous trace uses a clock estimated from a shared
heart waveform in ECG and EEG, with samples drawn only in held-out
support ranges. Vertical marks show the amplitude range of a group at
its recorded LSL timestamp. Gaps and unsupported conditions stay blank.

The [ECG release](https://github.com/GeorgeFejer91/Body-Swap-Hyperscanning-Site/releases/tag/study-ecg-2026-12-16)
includes the 266 previously released cardiac streams, the clock estimates
and a per-wearer condition timing table. The
[preview index](docs/assets/study/ecg/index.json) maps exact replay IDs
to SHA-256 names of the decompressed JSON. The files bind each trace to
one wearer and replay clock. Its condition window uses replay seconds.
The estimated intrapacket sample phase and the unknown ECG-to-EEG
artifact latency limit absolute heartbeat timing.

Run `node viewer/check-ecg-replays.mjs http://127.0.0.1:8000/ /path/to/chrome`
to verify the replay links and preview hashes and exercise the paired
layout and cursor in a browser.

## Catalogue and replay library

Build the public data catalogue from the sealed study payload and its verified archive index:

```sh
python3 viewer/stage-study-catalog.py /path/to/analysis/payload /path/to/analysis/downloads
node viewer/check-study-catalog.mjs http://127.0.0.1:8000/ /path/to/chrome
```

The catalogue serves CSV tables and a JSON trial index. The publication record in `docs/catalog/published-downloads.json` enables links once the replay deployment and download assets are ready.

Stage the portable replay library from the verified analysis payload:

```sh
python3 viewer/stage-replay-library.py /path/to/analysis/payload
node viewer/check-release-replays.mjs http://127.0.0.1:8000/ /path/to/chrome
```

The staging script verifies each replay checksum and the trial and dyad links. The browser check exercises checkout playback, timeline seeks, wearer labels, EEG availability, and keyboard focus.

To regenerate the nine study samples, pass a local JSON manifest to
`node viewer/pack-replays.mjs /path/to/manifest.json`. Use one entry per
combination with `condition`, `role`, and paths to the checked compressed
`motion` and browser `report` files. Keep this manifest with the private study
evidence. The packer checks the role labels and trial bounds before exporting
only the fields used for public avatar playback. It writes one compressed
`.bin.gz` motion file per trial. Each clip retains every selected source
timestamp, the pose values at the existing six-decimal export precision,
and the exact trial boundaries. The browser loads the shared `setup.glb`
once per page and requests the selected clip as needed.

Run `node --test viewer/replay-format.test.mjs` to check the replay format
and source-time playback.
