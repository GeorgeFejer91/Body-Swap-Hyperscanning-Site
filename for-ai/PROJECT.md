# Project contract

## Goal

Maintain the [public project website](https://georgefejer91.github.io/Body-Swap-Hyperscanning-Site/) and publish finished, approved data releases for the Body-Swap Hyperscanning Study. The site gives researchers and other visitors a study overview, an interactive 3D setup and movement preview, release documentation, and access information.

## Ownership

- GitHub Pages publishes the static homepage and its assets from `main:/docs`.
- [`viewer/`](../viewer/) owns the representative setup and recorded-motion
  playback. The homepage groups nine approved avatar replays into seven dyads
  using [public display numbers](../viewer/replay-dyads.json). These are assigned
  for the website. Update the grouping if an approved clip changes source dyad.
  The toolbar selects a dyad, and playback advances through that dyad’s
  available clips. One shared `setup.glb` supplies the rig and scene. Each trial
  ships a separate compressed motion clip with every retained source timestamp
  and joint sample at the existing export
  precision. Playback uses elapsed wall time and the source frame clock. Seeking
  and trial boundaries can interpolate between source frames. The default setup
  view shows the equipment table and camera routing. Both body-swap conditions
  cross-feed the cameras to the opposite Vive laptop. The control condition
  routes each camera to its own Vive laptop. Laptop outlines and first-person
  panels follow the recorded condition’s routing.
- The approved website assets contain avatar transforms, relative frame and
  trial timing, pose availability, and condition and role labels. Keep source
  media, participant identifiers, EEG and private evidence in the analysis
  repository. Additional participant-derived material requires release approval.
- The [public repository](https://github.com/GeorgeFejer91/Body-Swap-Hyperscanning-Site) owns the website and [release records](https://github.com/GeorgeFejer91/Body-Swap-Hyperscanning-Site/releases).
- The separate analysis repository owns working data, source reconciliation, and analysis. Bring only material approved for public sharing into this repository.
- Keep agent guidance in `for-ai/` and public deliverables outside it.

## Active checklist

- [ ] Prepare the first finished dataset for release. Confirm its public scope, access and reuse terms, documentation, and file hosting.
- [ ] Publish the approved release and link it from the website. Verify the public release page and every access link.

Use the [GitHub Pages deployment history](https://github.com/GeorgeFejer91/Body-Swap-Hyperscanning-Site/deployments) and [verification gates](VERIFICATION.md) to check the current site.
