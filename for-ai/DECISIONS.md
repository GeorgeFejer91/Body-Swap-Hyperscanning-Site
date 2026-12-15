# Decision log

Record only durable choices whose rationale future agents would otherwise have
to rediscover. Source and tests remain the authority for implementation facts.

## D-0001 — Separate the website from study operations

- Date: 2026-12-08
- Status: Accepted
- Decision: Use a new public repository for the project website and finished
  data releases. Keep data preparation and analysis in the existing repository.
- Consequences: GitHub Pages publishes from `main:/docs`. The analysis
  repository links to the public site and repository.

## D-0002 — Permit release of study data with original names excluded

- Date: 2026-12-09
- Status: Superseded by D-0003
- The project owner permits release of all study data except participants’
  original names. The [data release policy](PROJECT.md#data-release-policy)
  defines the scope and the [release checks](VERIFICATION.md#gate-2-focused-change)
  verify the exclusion.

## D-0003 — Publish reviewed study outputs

- Date: 2026-12-12
- Status: Accepted
- Decision: Keep raw inputs, extraction pipelines, and private evidence in
  the study workspace. Publish finished, verified, approved outputs through
  the site and its release catalogue.
- Consequences: The [data release policy](PROJECT.md#data-release-policy)
  governs the site tree and release attachments. The name exclusion still
  applies to every public output.
- Supersedes: D-0002

## Record format

For later decisions, add one compact entry with:

- identifier and title;
- date and status (`Proposed`, `Accepted`, `Superseded`, or `Rejected`);
- context;
- decision;
- consequences;
- supersession link when applicable.

Do not rewrite accepted history to hide a changed direction. Add a superseding
decision and link both entries.
