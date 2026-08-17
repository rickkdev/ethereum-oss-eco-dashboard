# First 100 tool repository activity

`pnpm activity-first-100 -- --fresh` measures the first 100 catalog tools with
one shared 30-day cutoff. A run can be resumed without `--fresh`.

`pnpm activity-pilot` refreshes the current no-result and zero-observation rows
plus representative positive controls before a full run. Both pilot and full
runs retrieve up to ten code-search pages per signature, checkpoint after every
tool, and reuse one cutoff. Use `pnpm activity-all -- --fresh` only when starting
a new full measurement window.

`pnpm activity-recover-git` checks previously unmeasurable tools that have an
official repository for exact git dependencies in supported manifests. The
default recovery pass inspects the first code-search page for every tool so the
whole catalog can be audited within GitHub's search limits. Set
`RECOVERY_PAGE_LIMIT=10` to deepen a checkpointed follow-up run. README and
documentation mentions never qualify as dependency evidence.

## Evidence policy

- Package evidence must be an exact direct dependency in a supported manifest.
- Container, config, and CLI evidence must use an official identifier, pass
  exact default-branch verification, and occur in at least five independent
  non-vendor repositories.
- Endpoint evidence additionally requires at least ten independent repositories
  and a reviewed precision of at least 95%.
- Forks, archives, disabled repositories, mirrors, templates, vendor-owned
  repositories, near filenames, partial tokens, and unverified search hits are
  excluded.

Accepted and rejected signatures live in
`data/tool-activity/signature-audit.json`. The generated dashboard data is
`public/tool-activity-first-100.json`; each included repository records its
signature ID, evidence class, and default-branch evidence URL.

GitHub code search returns a ranked indexed sample, not a population census.
Rates from package, container, config, CLI, and endpoint evidence therefore
describe different forms of repository usage and are labeled separately.
