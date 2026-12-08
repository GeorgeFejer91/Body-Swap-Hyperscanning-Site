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
