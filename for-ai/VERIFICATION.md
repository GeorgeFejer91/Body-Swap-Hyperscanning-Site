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
- Review the intended public tree and release attachments before publishing.
  Match every study data file to the approved finished release manifest and
  verify the checksums. Inspect contents, filenames, metadata, and documentation
  for participants’ original names, raw inputs, private paths, and other
  restricted material under the [data release policy](PROJECT.md#data-release-policy).
  Check access terms and access links for the release package.

## Gate 3: local integration readiness

Verify the intended change through its normal local entry point. For viewer
changes, build the assets, serve `docs/`, and check the affected view or
interaction in a browser. Confirm GitHub Pages publishes `main:/docs` before
publishing.

### Avatar mapping

Run `npm run build` in `viewer/` when changing the rig or publishing a new
model. Both model export and replay packing check the four wrist and ankle
attachments per participant against the shared left and right geometry.

### Replay transfer

The private study owns the full-take comparison of the finished 3D video
against the exact original camera frames. Accept a proposed replay ID only
with the coordinator’s approval for its exact checksum. Confirm that the
candidate edition’s replay file, clock, wearer mapping, condition, labels,
and linked EEG or missing-data indicators agree with the approved manifest.
Check the live catalogue and download links against that edition. Keep the
source footage and video comparison evidence in the private study workspace.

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
