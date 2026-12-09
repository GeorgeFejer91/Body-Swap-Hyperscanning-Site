# Body-Swap Hyperscanning Study

This repository hosts the public project website and future data releases for the Body-Swap Hyperscanning Study.

- [Study website](https://georgefejer91.github.io/Body-Swap-Hyperscanning-Site/)
- [Data releases](https://github.com/GeorgeFejer91/Body-Swap-Hyperscanning-Site/releases)
- [Project context for AI agents](for-ai/README.md)

The website is served from `docs/` on `main`. The interactive homepage shows the lab setup and illustrative avatar movements across the nine study configurations. Finished, approved datasets will be listed on the website with their access and reuse terms.

To regenerate the model and the browser bundle after editing `viewer/`, run:

```sh
npm ci --prefix viewer
npm run build --prefix viewer
```

Serve `docs/` over HTTP to preview the homepage locally.
