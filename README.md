# Body-Swap Hyperscanning Study

This repository hosts the public project website and future data releases for the Body-Swap Hyperscanning Study.

- [Study website](https://georgefejer91.github.io/Body-Swap-Hyperscanning-Site/)
- [Data releases](https://github.com/GeorgeFejer91/Body-Swap-Hyperscanning-Site/releases)
- [Project context for AI agents](for-ai/README.md)

The website is served from `docs/` on `main`. The interactive homepage shows the lab setup and one de-identified recorded avatar replay for each of the nine study configurations. Finished, approved datasets will be listed on the website with their access and reuse terms.

To regenerate the model and the browser bundle after editing `viewer/`, run:

```sh
npm ci --prefix viewer
npm run build --prefix viewer
```

Serve `docs/` over HTTP to preview the homepage locally.

To regenerate the approved replay assets, pass a local JSON manifest to
`node viewer/pack-replays.mjs /path/to/manifest.json`. Use one entry per
combination with `condition`, `role`, and paths to the checked compressed
`motion` and browser `report` files. Keep this manifest with the private study
evidence. The packer checks the role labels and trial bounds before exporting
only the fields used for public avatar playback.
