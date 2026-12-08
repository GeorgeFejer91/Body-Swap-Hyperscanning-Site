# Project contract

## Goal

Reconstruct every recorded participant interaction as synchronized skeletal
motion on the two existing browser-based 3D avatars. Keep the same avatars
across conditions and drive their movements from the corresponding original
video frames.

Cover all nine combinations of the three viewing conditions (curtain up with
body swap, curtain down with body swap, and curtain up with normal view) and
the three task conditions (participant A leads and B follows, participant B
leads and A follows, and joint action). Use the study's recorded condition
labels and role assignments to identify each take.

## Website mission

Maintain the [public project website](https://georgefejer91.github.io/Body-Swap-Hyperscanning-Site/) and publish finished, approved data releases for the Body-Swap Hyperscanning Study. The site gives researchers and other visitors a study overview, release documentation, and access information.

## Ownership

- GitHub Pages builds the website from `docs/` on `main`. The site uses GitHub Pages' Minimal Jekyll theme.
- The [public repository](https://github.com/GeorgeFejer91/Body-Swap-Hyperscanning-Site) owns the website and [release records](https://github.com/GeorgeFejer91/Body-Swap-Hyperscanning-Site/releases).
- The separate analysis repository owns working data, source reconciliation, and analysis. Bring only material approved for public sharing into this repository.
- Keep agent guidance in `for-ai/` and public deliverables outside it.

## Active checklist

### Participant motion reconstruction

- [ ] Locate the original recordings, trial annotations, and current browser
  viewer. Inventory every interaction by viewing condition, task condition,
  take, participant, and source video or camera. Reconcile coverage across all
  nine combinations and record any missing sources.
- [ ] Reconstruct synchronized skeletal motion for both participants in each
  take, including body position and orientation, posture, limb movement, and
  hand and foot positions. Use matching camera views where available and
  document occluded or uncertain motion and any interpolated intervals.
- [ ] Retarget each participant's motion to the corresponding existing avatar
  and play each take in the browser with the original timing, relative
  positions, and leader, follower, or joint-action roles.
- [ ] Verify every take against its original recordings using synchronized
  browser playback. Check participant identity, condition and role labels,
  timing, and movement correspondence for both avatars, including hands, feet,
  and body posture. Record reconstruction gaps and keep the goal open while
  source takes lack a verified browser replay.

### Dataset release

- [ ] Prepare the first finished dataset for release. Confirm its public scope, access and reuse terms, documentation, and file hosting.
- [ ] Publish the approved release and link it from the website. Verify the public release page and every access link.

Use the [GitHub Pages deployment history](https://github.com/GeorgeFejer91/Body-Swap-Hyperscanning-Site/deployments) and [verification gates](VERIFICATION.md) to check the current site.
