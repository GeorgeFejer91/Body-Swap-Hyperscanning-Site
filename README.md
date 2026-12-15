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
