# Project contract

## Goal

Present the private study's approved skeletal motion on the two existing
browser-based 3D avatars. Keep the same avatars across conditions and play
each take on its original camera clock. Both avatars must look as smooth as
the synchronized original footage at normal speed, with zero visible added
jitter, while preserving the timing and detail of their movements.

Cover all nine combinations of the three viewing conditions (curtain up with
body swap, curtain down with body swap, and curtain up with normal view) and
the three task conditions (participant A leads and B follows, participant B
leads and A follows, and joint action). Use the study's recorded condition
labels and role assignments to identify each take.

## Website mission

Maintain the [public project website](https://georgefejer91.github.io/Body-Swap-Hyperscanning-Site/) and publish finished data releases for the Body-Swap Hyperscanning Study. The site gives researchers and other visitors a study overview, an interactive 3D setup and movement preview, release documentation, and access information.

## Data release policy

Publish only finished, verified study outputs approved for public release,
such as analysis-ready tables and signals, qualified replays, and their public
documentation. Keep original recordings, raw study data, extraction pipelines,
and private evidence in the study workspace or its designated private storage.
Exclude participants’ original names and other private material from released
files and metadata. Approved releases may use original study IDs.
Apply the [release checks](VERIFICATION.md#gate-2-focused-change) before staging
or publishing release files.

## Ownership

- GitHub Pages publishes the static homepage and its assets from `main:/docs`.
- [`viewer/`](../viewer/) owns the representative setup and recorded-motion
  playback. The homepage loads the [released replay catalogue](../docs/assets/study/replay-library/index.json).
  The [nine representative clips](../viewer/replay-dyads.json) are available
  when the catalogue cannot load. First-person panels display the approved original
  study IDs for the headset wearers in seats A and B. The default 3D view, role labels,
  and first-person panels place odd-numbered B on screen-left and even-numbered
  A on screen-right. This viewpoint is opposite the audited room-camera
  viewpoint. If an approved clip changes source dyad, verify its camera and seat
  assignments before updating the mapping.
  The two dyad selectors split viewer coverage by the nine distinct movement
  trials. Full coverage requires a full-trial replay with both EEG traces for
  each trial. The experiment timeline shows the two eye-gazing periods,
  RS0–RS9 and three task blocks. Even resting codes indicate instructed eyes
  open and odd codes eyes closed. The [phase map](../docs/assets/study/timeline.json)
  makes all planned phases inspectable even when the pair has no replay.
  Regenerate it from the public tables with the [timeline builder](../viewer/stage_timeline.py).
  Preserve competing labels and clock-order conflicts. Never infer gaze,
  eye closure or fixation from a phase name or the avatar pose.
  The [replay staging script](../viewer/stage-replay-library.py) orders each
  pair's tasks on a shared camera or XDF clock. The viewer labels schedule
  fallback and unknown order explicitly. Each solid box follows its own
  replay clock, including excerpts and interrupted attempts. Catalogue
  links continue to select the exact replay with `?trial=`. Play runs from
  the selected task through the last available take in timeline order.
  The overview, both first-person views and the EEG and ECG panels share the
  current replay clock. Camera routing never swaps the signal wearers.
  Overlay the approved [Blender preview index](../docs/assets/study/motion/index.json)
  by exact trial key. Keep interrupted attempts distinct and preserve
  `?archive=1` for the original replay library. The preview approval covers
  verified avatar motion only. Full-take comparison remains with the study.
  The [EEG preview index](../docs/assets/study/eeg/index.json) maps replay
  IDs to condition markers, participant IDs, signal checksums and channels.
  See the [display format and verification rules](../README.md#eeg-replay).
  One shared `setup.glb` supplies the rig
  and scene. Each trial ships a separate compressed recording with its source
  timestamps and joint samples. Playback uses elapsed wall time and interpolates
  on the source frame clock. The released 065–066 control follower trial uses
  the reviewed motion excerpt after camera, rig and frame checks. It plays on
  the full trial clock with its recorded EEG.
  The shared shoes follow each avatar’s ankle joints. The hands follow the
  wrists with a fixed, relaxed finger pose. Shoe size and finger posture
  are illustrative across dyads. Every future participant model and take must
  map these same [hand](../viewer/hand.mjs) and [shoe](../viewer/trainer.mjs)
  surfaces to its anatomically matching wrists and ankles. Take-specific fits
  may place, orient and size the shared parts to match the available evidence.
  The setup shows color-matched camera outlines and cables from the headsets
  to the Vive laptops. In both body-swap conditions the
  leads cross in front of the desktop monitor and feed the opposite laptops.
  In the control condition each lead feeds its own laptop. Laptop outlines and
  first-person panels follow the selected routing.
- The approved website assets contain avatar transforms, relative frame and
  trial timing, pose availability, condition and role labels, and the original
  study codes for the displayed participants.
- The [public repository](https://github.com/GeorgeFejer91/Body-Swap-Hyperscanning-Site) owns the website and [release records](https://github.com/GeorgeFejer91/Body-Swap-Hyperscanning-Site/releases).
- The private study repository owns raw data, source reconciliation,
  extraction, analysis, and private release staging. The site owns public
  packaging, rendering, hosting, and access verification for approved outputs
  under the [data release policy](#data-release-policy).
- Keep agent guidance in `for-ai/` and public deliverables outside it.

## Active checklist

Private source reconciliation, extraction, calibration, and motion fitting
are tracked in the private study's unified resume checklist. The study also
owns motion qualification through its full-take video comparison. The site
owns release verification for approved outputs.

### Viewer and publication

- [x] Check [Blender display previews](../README.md#blender-previews) for all
  nine task combinations. The [asset check](../viewer/check-blender-replays.mjs)
  decoded 343 previews with 1,611,578 frames, 575 EEG and 78 ECG wearer traces.
  The [browser check](../viewer/check-blender-playback.mjs) exercised all nine
  tasks for 005–006 and the 50 previews with supported ECG. The
  [Pages deployment](https://github.com/GeorgeFejer91/Body-Swap-Hyperscanning-Site/actions/runs/49901637497)
  served all 686 referenced motion, EEG and ECG assets with matching compressed
  bytes and decoded checksums. Maintain separate checks for the original
  216 replays and their published checksums.

- [x] Check [the timeline](../README.md#experiment-timeline) for all 48 pairs.
  The map tests check the 1,008 planned phases, the two additional attempts
  and every published movement clock. The browser check visits every pair.

- [x] Package [the annotated EEG supplement](https://github.com/GeorgeFejer91/Body-Swap-Hyperscanning-Site/releases/tag/study-eeg-previews-2026-12-16)
  for the 154 replays with EEG. The [verified build](https://github.com/GeorgeFejer91/Body-Swap-Hyperscanning-Site/actions/runs/49828757343)
  supplies 305 wearer previews. The browser decoder accepted all 154 files
  and a nine-task browser check matched both cursors to movement time at
  each midpoint. The 62 motion-only records retain their coverage status.

- [ ] Check the baseline catalogue against the approved manifest, including
  all 432 trial entries, 216 previews, and 223 download assets. Verify
  anonymous archive access and research import on the deployed revision.
- [ ] Verify approved replay IDs and checksums, source presentation
  timestamps, both wearer labels, linked EEG and missing-data indicators.
  Use the [replay transfer checks](VERIFICATION.md#replay-transfer).
- [ ] Publish each approved edition and verify its links, deployed revision,
  catalogue filters, and archived payloads from the public entry points.

## Prior participant motion work and evidence

- The browser viewer has an approved replay for each of the nine condition
  and task combinations.
- The private study tracks original recordings, annotations, and remaining
  coverage gaps by condition, task, take and participant.
- Source reconstruction covers both participants' synchronized body position,
  orientation, posture, limbs, hands and feet. The private evidence records
  occlusions, uncertain observations, and interpolated intervals.
  The packer applies [source-reviewed pose repairs](../viewer/reviewed-pose-repairs.json)
  to matching exports. The review repaired 105 brief pose failures across
  nine clips and reconstructed both participants' legs in `control-a`
  from measured shoe holds and transitions. In the same replay, the
  source-based fit covers seat A's left arm at 21.57–42.98 s,
  46.00–66.69 s, and 78.63–107.24 s, seat B's right arm at
  28.50–64.02 s and 81.83–105.00 s, and seat B's left arm at
  35.88–57.41 s. The new left-arm fit follows the wrist turn, hand
  overlap, separation, and lowering on 647 original camera frames.
  Two seat A pose samples at 14.37 s and 14.47 s were corrected
  against the original torso and arm hold. The fitted take and source
  comparisons live in the analysis repository's private control-follower
  review. In the 025–026 open-curtain swap replay, seat A's opening
  fit follows both wrists, the torso, and the headset from the camera
  lead-in through 17.98 s. It retains the reach towards the shin and
  the wrist holds while the legs lift. Both shoes follow the crossed
  lead-in, uncrossing, and staggered lift through the 22.27 s contact
  used to join the later calibrated foot path. The flagged wrist,
  ankle, and headset steps at the opening holds fell from 29–40 cm
  to under 0.2 mm. Paired arm fits continue at 18.05–48.97 s,
  49.01–62.94 s, 62.97–72.97 s, and 73.01–94.01 s.
  The paired-arm fit follows the staggered reach, wrist fold, and
  unclasp. It reduced the flagged wrist steps near 36.09 s, 36.67 s,
  and 39.29 s from about 58–61 cm to at most 1.2 mm.
  The fit preserves the shoes' positions at the original frame times.
  The same source review follows seat A's left and right shoes from
  the end of the opening leg exchange through 151.97 s. The fit keeps
  stationary shoes planted and retains the left toe lift near 78 s and
  the right-foot slide near 105 s. The camera fit also
  follows seat A's torso and both arms at 94.05–152.48 s and
  158.05–167.47 s. Hip contact measurements keep the knees steady
  throughout those passages while retaining the fitted shoe paths.
  The closing fit follows seat A's headset from 151.01 s through the
  camera outro and covers the remaining arm and torso spans after
  152.48 s. The fit retains the hands lowering to the lap, the left hand
  crossing over the right forearm, the separate shoe slides, and the head
  lift near 190 s. The checked headset jumps of 11–68 cm, including at the
  trial end, fell below 0.5 mm per frame. The private closing review holds
  the camera measurements, time-matched comparison frames, and packed
  replay checks.
  The middle fit fills in seat A's headset from 18.06–150.97 s
  and follows the seated torso from 18.06–94.01 s. The camera
  measurements preserve the forward lean, head turn, and return near
  79–87 s. The fitted hand and shoe positions agree with the prior
  paths within 3 µm at the original frame times. All 28 previously
  flagged headset and torso reversals fell below 0.1 mm.
  Seat B's shoe fit covers all 6,207 original camera frames and follows
  the opening leg exchange and separate foot slides at 107–109 s. The
  fit removes the 47.50 s shoe jump and carries both contacts through the
  catalogue lead-in and outro. Source tracking steadies seat B's pelvis,
  knees, torso, and headset across the full camera timeline while
  retaining the fitted shoe contact on the original frames.
  The paired-arm fit now follows seat B from lead-in through the outro.
  It preserves the delayed second reach, both forearm crossings, and
  the raised hold and release. Right-wrist steps near 62.61 s and
  63.68 s fell from about 27 cm to 0.1 mm or less per frame. The later
  arm fit retains the gradual forward lean, the hand crossing near
  169 s, and the upward head tilt near 190 s. It reduced flagged
  right-wrist steps of 33–45 cm to at most 4.4 mm near 96.45 s,
  153.74 s, and 168.81 s. The private 025–026 reviews hold the source
  and browser evidence. The original catalogue clock and EEG remain
  available. The nine packed trial windows retain their original
  presentation timestamps.
- Retarget each participant's motion to the corresponding existing avatar
  and play each take in the browser with the original timing, relative
  positions, and leader, follower, or joint-action roles.
- Historical browser comparisons checked pose and display cadence. The
  viewer samples at display time and batches rigid meshes across compatible
  materials. Simplifying small equipment meshes cut the measured overview
  geometry from 287,980 to 240,956 triangles. Both avatars retain the
  same meshes and rig transforms. The 025–026 cadence comparison found
  that replay alone still missed display frames. The prototype WebGPU
  renderer had longer frame intervals than WebGL on the same display.
  The private 025–026 and control-follower reviews hold the cadence traces
  and source checks. In the 025–026 paired-arm review, 39 native camera
  frames aligned with each browser version. Six synchronized 1× passages
  on the fitted replay still showed 95th-percentile render intervals of
  100–217 ms. The Seat B arm review aligned 56 source frames per
  browser version. Seven synchronized 1× passages with default overlay
  settings still had 95th-percentile render intervals of 83–133 ms.
  The opening review aligned 64 separate source frames per browser
  version. Seven opening comparisons at 1× still had 95th-percentile
  render intervals of 83–117 ms. The earlier seat B review matched
  68 source frames per browser version. Its seven comparisons at 1×
  had 95th-percentile render intervals of 83–133 ms. The seat A closing
  review matched 71 original frames per browser version. Its seven
  synchronized 1× passages had 95th-percentile render intervals of
  100–133 ms. The middle review matched 119 original frames per browser
  version. The packed audit found zero reversals at its 4 cm threshold
  in 025–026. The seven middle passages at 1× still had 95th-percentile
  render intervals of 100–133 ms. An experimental cache for fixed scene
  geometry cut the regular overview draw to 131,740 triangles. With
  shadows enabled, the measured comparison still had a 117 ms
  95th-percentile render interval. Experiments with cached shadow depth,
  reduced tessellation, and smaller first-person drawing buffers
  did not consistently match source playback cadence. The replay
  still needs a full-speed comparison of the complete take.
  Before source fitting, the native-frame screen found a 1.70 m ankle
  excursion in 027–028's third-person follower take at camera time
  192.945 s while the original shoes held still. The browser
  applies a camera- and rig-matched fit for both participants' seated
  roots, legs, torsos, headsets, and arms over all 7,316 source frames.
  The leg fit follows the planted holds, extension, both crossings,
  uncrossing, and final lowering. The torso and headset fit follows
  the collar and headset landmarks and limits backward lean to the
  avatar backrest. The arm fit uses reviewed hand identities and
  original camera measurements through the folded opening, staggered
  reaches, forearm crossings, raised hand hold, and knee contacts.
  It estimates elbow depth and palm roll from the single camera and
  uses the rig's original reach and finger geometry. The original
  catalogue data and EEG retain their recorded clock. The packed
  audit found zero reversals at its 4 cm threshold in the fitted
  lower body, torso, headset, elbows, and wrists. The 1.70 m ankle
  excursion fell below 0.001 mm, the 1.20 m headset excursion at
  camera time 32.752 s fell below 0.02 mm, and the 1.12 m right-wrist
  excursion at camera time 141.057 s fell below 0.22 mm. The browser
  matched 66 native camera frames per version. Across nine matched
  passages at 1×, frame intervals remained at 117–133 ms at the 95th
  percentile. An instrumented Chrome passage measured 88 ms at the
  95th percentile for regular overview GPU draws and 113 ms when
  shadows refreshed. JavaScript submission took 5 ms and 15 ms at
  the 95th percentile. The browser build now simplifies rigid geometry
  at export with a 1.3 mm world-space mesh tolerance. The GLB fell from
  4.34 MB to 1.37 MB and the overview draw from 240,956 to 128,947
  triangles. The model check confirmed identical joint transforms,
  skinned geometry, materials, and deforming cable vertices. In six
  paired 027–028 measurements, 95th-percentile regular overview GPU
  time fell from 83–92 ms to 66–70 ms. With GPU profiling disabled,
  browser frame intervals at the 95th percentile were 117–133 ms for
  the compact build and 133–134 ms for the previous geometry. The
  30 fps source presents a frame about every 33 ms. The replay still
  misses source cadence and needs full-take visual verification for
  zero added jitter. A draw-batching probe stayed near 117 ms.
  Moving lighting to the vertex shader or caching stationary room
  color and depth reached about 100 ms in the same 027–028 passage,
  with the prototype removing shadows and antialiasing. The scene
  retains its existing renderer. The catalogue screen uses the
  browser's reviewed motion overlays. It found reversals at or above
  4 cm in 213 of 216 takes, with zero candidates in the fitted 015–016,
  025–026, and 027–028 takes. Camera-matched frames confirmed avatar jumps
  during source stillness in 005–006's curtain-down leader take near
  7.168 s and 015–016's curtain-up joint-action take near 127.409 s.
  For 015–016, the seated fit now follows the planted shoe holds,
  participant 015's two opening foot placements, and both participants'
  torso and headset motion across 4,122 native frames. The packed audit
  found zero reversals at its 4 cm threshold in the 18 fitted pose tracks.
  The 1.47 m ankle excursion at 127.409 s fell below 0.01 mm. The paired
  arm fit uses source hand observations at all 4,122 frame times and
  reviewed hand paths through occlusions. It follows the alternating
  raises, crossed-arm contacts, claps, chest touches, and late side
  reaches. The arm reversal count fell from 757 to zero. The 1.04 m
  wrist excursion at 76.449 s fell to 1.4 mm. The browser comparison
  matched 31 camera frames per version. Across seven synchronized 1×
  passages, the fitted replay had 117–150 ms frame intervals at the
  95th percentile. Over the complete 137.441 s take, the replay and
  source reached the same endpoint. Chrome animation callbacks were
  117 ms apart at the 95th percentile, and Chrome reported 2,144
  dropped source frames during the synchronized comparison. In the
  027–028 rendering probes, clearing all three WebGL surfaces with
  zero triangles still took 67 ms between animation callbacks at the
  95th percentile. The single-canvas renderer with shadows and
  antialiasing disabled took 100 ms. Holding the rendered canvases
  while the source played brought that interval to 33 ms. A later
  full 243.969 s comparison of 027–028 reached the same endpoint as
  the source. Animation callbacks were 67 ms apart at the 95th
  percentile, with a 1.32 s gap around camera time 180 s. The private
  reviews hold the traces. The full-take smoothness gate remains open.
  The control follower fit still shows seat B elbow motion near 42.31 s.

#### Replay smoothness handoff

This historical handoff records prior fits, the compact rig, and browser
diagnostics. The private study owns qualification through the full-take
video comparison. Keep source videos and comparison media in that workspace.
The timing traces and 005–006 source registration are under
`data-local/motion-reconstruction/replay-smoothness-review/` in that workspace.

- Earlier renderer tests compared the original video with the overview and
  both first-person views on the same display. The documented passages include
  015–016 near 74.45 s and 027–028 near 179 s.
- The 005–006 curtain-down leader fit uses the exact 6,238 source
  frame times. Start with seat A's torso and left-wrist excursion near
  7.168 s. The existing registration covers the opening and records gaps
  in the headset landmarks after 170 s. Re-register those gaps with the
  visible source features before fitting the full take.
- Re-run the catalogue jitter audit after each set of source fits and
  check the largest remaining excursions against their matching footage.
  Preserve deliberate fast movements, pose detail, and the original clock.
- Use the [replay transfer checks](VERIFICATION.md#replay-transfer) to match
  each approved file and catalogue entry to the private study’s selection.

Use the [GitHub Pages deployment history](https://github.com/GeorgeFejer91/Body-Swap-Hyperscanning-Site/deployments) and [verification gates](VERIFICATION.md) to check the current site.
