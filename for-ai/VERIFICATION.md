# Verification and readiness gates

Evidence must match the claim. Missing dependencies, credentials, hardware, or
runtime access produce `BLOCKED` or `NOT RUN`, never `VERIFIED`.

## Result vocabulary

- `VERIFIED`: the named check directly observed the claimed surface and passed.
- `PARTIAL`: some required evidence passed and the missing scope is named.
- `BLOCKED`: a concrete external or authority blocker prevented the check.
- `NOT RUN`: the check was intentionally not applicable or not attempted, with
  the reason stated.

## Gate 0: bootstrap readiness

From the repository root:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File for-ai/scripts/check-context.ps1 -ProjectRoot . -RequireRemote
git status --short
git rev-parse HEAD
git ls-remote origin refs/heads/main
```

Pass when the context checker succeeds, the intended tree is clean, and local
`HEAD` equals `origin/main`. When PowerShell is unavailable, inspect the required
files, resolve local Markdown links, review staged names and contents, and compare
the local and remote SHAs with Git. Record the checks actually run.

## Gate 1: task contract

Before implementation, name:

- the observable user outcome;
- affected product surface and owner;
- acceptance criteria;
- focused check that can fail for the requested behavior;
- broader checks required by affected boundaries;
- explicitly deferred work.

## Gate 2: focused change

- Check the front matter and links in the changed Markdown and run `git diff --check`.
- Review the intended public tree before pushing. For study data, verify that
  public file contents, filenames, metadata, and documentation exclude
  participants’ original names under the [data release policy](PROJECT.md#data-release-policy).
  For a dataset release, also verify the package, access terms, and access links.

## Gate 3: local integration readiness

Verify the intended change through its normal local entry point. For viewer
changes, build the assets, serve `docs/`, and check the affected view or
interaction in a browser. Confirm GitHub Pages publishes `main:/docs` before
publishing.

### Avatar mapping

Run `npm run build` in `viewer/` when changing the rig or publishing a new
model. Both model export and replay packing check the four wrist and ankle
attachments per participant against the shared left and right geometry.

### Replay smoothness

Compare the website's 3D replay side by side with the matching original video
in the same browser and on the same display at normal speed. Align the trial
boundaries to the original presentation timestamps. Review both avatars through
stillness, movement onsets, fast motion, stops, and occlusions. The replay
passes when both avatars look at least as smooth as their source movements
throughout the take, with zero visible added jitter, stepping, freezes, or
lag. During source stillness, check the head, torso, hands, and feet for
unwanted movement. During action, check for brief reversals and abrupt
pose jumps. Verify deliberate quick movements, their timing, and the
participants' relative timing against the source.

Record the replay build, source interval, browser and display, and any failing
timestamps. Compare source frame timing, browser render cadence, and adjacent
pose samples when diagnosing a discrepancy. Serve `docs/` locally and run the
catalogue comparison with a desktop Chrome executable and the matching local
source file.

```sh
node viewer/check-replay-playback.mjs http://127.0.0.1:8000/ /path/to/chrome DYAD/TAKE /path/to/source.mp4
```

Provide start and end times in source seconds as the last two arguments to
review a passage. The command checks the source hash and records animation
callbacks, the replay slider clock, and source video callbacks and drops. Keep
the results with the private review evidence. Use the visual review to judge
actual presentation and pose jitter. Run
`node viewer/audit-replay-jitter.mjs --catalogue` to locate large one-frame
reversals in the selectable takes with the same reviewed motion as the
browser. Run it without the flag to screen the nine representative clips.
Review the flagged moments against the footage and keep unverified
intervals open. Timing measurements and isolated screenshots are diagnostic
evidence.

## Gate 4: publication

1. Review status and diff; preserve unrelated changes.
2. Confirm only intended paths are staged.
3. Confirm all required gates passed or are honestly reported.
4. Create one coherent commit under normal repository policy.
5. Push without force and without bypassing protection or secret scanning.
6. Verify the remote commit and required CI/deployment for that exact SHA.
7. Fetch the live HTTPS page without authentication and check the changed
   content or asset, the study heading, release status, and public release
   link.

## Handoff evidence

Report exact commands or observed surfaces, results, untested scope, commit SHA,
remote synchronization, CI/deployment state, and whether `for-ai/` changed.
