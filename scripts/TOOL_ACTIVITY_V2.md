# Tool activity V1 and V2

V1 is frozen in `public/tool-activity-v1.json`. It preserves the exploratory
measurement, including the one row where Code Search and GitHub Dependents were
merged.

V2 is generated with:

```sh
pnpm activity-v2
```

The command reads V1 and writes:

- `public/tool-activity-v2.json`
- `public/tool-activity-v1-v2-comparison.json`

V2 deliberately uses the same run timestamp and 30-day cutoff as V1. It is a
methodology comparison, not a fresh activity window.

## V2 primary cohort

- One GitHub Code Search-family source is used per tool.
- Exact default-branch verification and V1 exclusions are preserved.
- Exact Git-dependency searches count as Code Search-family discovery.
- Verified cohorts are deterministically capped at 100 repositories with the
  seed `ethereum-report-activity-v2`.
- A minimum of 30 verified repositories is required to publish a rate.
- Dependency-graph results remain in `secondarySources` and never enlarge the
  V2 headline denominator.

This design makes the cross-tool sampling budget explicit and prevents a tool
from receiving a larger headline cohort only because GitHub exposes Dependents
data for its package.

## Interpretation

Code Search is still a ranked public sample, and evidence classes are not
identical. Comparisons within an evidence class are stronger than comparisons
between package, configuration, container, CLI, and Git-dependency evidence.

The comparison document records sample and rate deltas, status changes, source
removal, and confidence-interval overlap for all catalog tools. A non-overlap
between V1 and V2 intervals is evidence that source choice materially affected
the result.

## Future fresh V2 run

The current V2 intentionally reuses the V1 window. A future fresh window should
run the same bounded Code Search collection for every accepted signature and
collect GitHub Dependents for every eligible official package as a separate
validation source. It must not merge the validation cohort into the primary
rate.
