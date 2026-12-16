# Body-Swap Hyperscanning Study

This repository hosts the public project website and approved, finished data
releases for the Body-Swap Hyperscanning Study. The private study workspace
holds the original data and runs the extraction and analysis pipelines.

- [Study website](https://georgefejer91.github.io/Body-Swap-Hyperscanning-Site/)
- [Data catalogue](https://georgefejer91.github.io/Body-Swap-Hyperscanning-Site/catalog/)
- [Data releases](https://github.com/GeorgeFejer91/Body-Swap-Hyperscanning-Site/releases)
- [Project context for AI agents](for-ai/README.md)

The website is served from `docs/` on `main`. The interactive homepage plays recorded avatar motion and matched EEG where available. The coverage CSV accounts for all 432 planned trials, including trials without a qualified replay.

To regenerate the model and the browser bundle after editing `viewer/`, run:

```sh
npm ci --prefix viewer
npm run build --prefix viewer
```

Serve `docs/` over HTTP to preview the homepage locally.

## EEG replay

Select a dyad and press **Play movement**. The timeline advances through
the available tasks in order, skipping dashed phases. Click a different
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
