# Agent workflow, context maintenance, and Git policy

## Working loop

1. Read `AGENTS.md`, then the router, durable project goal, and active checklist.
   Resume GSD state when present; keep one task-state owner.
2. Inspect Git status, branch, remotes, existing worktrees, and task-owned code.
   Follow the shared skill baseline in `SKILLS.md`.
3. Preserve user work and distinguish pre-existing failures from regressions.
4. Apply YAGNI: check the existing owner before adding anything.
5. Implement one bounded outcome and verify it proportionately.
6. Review the diff for accidental scope, secrets, generated output, and stale
   context.
7. Publish verified website changes in the current session under the rules
   below. Record the deployment evidence, blockers, and next action in the
   active checklist when they affect the project goal.

## Control-plane update triggers

Update the narrowest canonical file in the same change when any durable fact
changes:

- project goal, non-goal, user workflow, or supported surface;
- module ownership, architecture boundary, external contract, or schema;
- required skill route or verified fallback;
- acceptance criterion, validation command, evidence limit, or release gate;
- security, privacy, safety, licensing, or publication boundary;
- durable decision or repeatedly rediscovered failure mode.

Keep chat transcripts, daily narration, raw logs, private machine paths,
speculative ideas, secrets, and participant data out of durable policy. Keep
short last-observed branch/commit state, blockers, and next action in the active
task handoff owner. Recheck that state at the next session; Git and source
remain authoritative.

## Git checkpoints and publication

Use Git history for versions and rollback. Reuse native Codex worktrees; use
`superpowers-using-git-worktrees` when substantial work needs isolation. Never
create duplicate source folders for versioning. Preserve uncommitted work and
require explicit authorization before destructive resets or worktree removal.

- Inspect status and diff before and after edits.
- Stage explicit paths; never absorb unrelated work to make the tree clean.
- Keep one coherent concern per commit and checkpoint meaningful milestones.
- Publish requested website changes in the same session once the focused and
  local integration checks pass. Integrate the verified changes into `main`
  and push to `origin` promptly. Use the required PR workflow if branch rules
  require it. A request to keep a change local takes precedence.
- For a request to push all changes, inspect every worktree and include all
  requested public work, including reviewed uncommitted changes. Every branch
  on this remote is public. Apply the [data release policy](PROJECT.md#data-release-policy)
  and [release checks](VERIFICATION.md#gate-2-focused-change) before pushing
  study data from any worktree.
- Never force-push, rewrite shared history, bypass branch protection, bypass
  secret scanning, or publish known-broken/private material.
- If credentials, network, CI, conflicts, ownership, or validation block
  publication, report the exact blocker and preserve the ready local state.
- After pushing, verify the remote SHA, wait for the applicable deployment,
  and check the changed public page and assets before handing off.

## Self-review

Run `for-ai/scripts/check-context.ps1`. Then review control-plane changes for
contradictions, duplication, stale facts, oversized always-read material, and
rules that lack a current consumer. Consolidate or delete rather than append
forever.

## Itemized handoff

- Outcome and affected product surfaces.
- Intended files changed; unrelated work left untouched.
- Verification run, result, and evidence limitations.
- `for-ai/` update: yes/no and why.
- Commit SHA, branch, remote sync, CI/deployment result.
- Remaining blocker or next smallest product decision.
