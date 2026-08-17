# Tool activity benchmark

This benchmark compares Foundry and Hardhat projects using the same measurement
method. It does not use GitHub's package Dependents page.

## Method

- Find Foundry candidates through `foundry.toml`.
- Find Hardhat candidates through `hardhat.config.*`.
- Deterministically sample up to 1,000 candidates per tool.
- Confirm signatures on the default branch. Hardhat must also be declared in the
  nearest `package.json` dependency section.
- Exclude forks, archives, disabled repositories, mirrors, templates, and
  repositories without a default-branch commit.
- Count repositories whose latest default-branch commit is within the requested
  activity window.
- Report a 95% Wilson confidence interval and the overlap between both cohorts.

The sample is reproducible for a given search result set and seed. GitHub code
search exposes at most 1,000 ranked results, so the interval represents the
retrievable sample and does not remove search-ranking or indexing bias.

## Run

```sh
pnpm activity-benchmark
```

The CLI uses `GITHUB_TOKEN`, or securely reads the active GitHub CLI credential.
Results are written to `data/tool-activity/benchmark.json`, `foundry.json`, and
`hardhat.json`.

For a fast validation run:

```sh
pnpm activity-benchmark -- \
  --sample-size 10 \
  --candidate-pages 1 \
  --output /tmp/tool-activity-smoke
```

Available controls:

```text
--sample-size <n>      Candidate sample target per tool
--candidate-pages <n>  Code-search pages per tool, from 1 through 10
--window-days <n>      Activity cutoff in days
--seed <text>          Deterministic sampling seed
--output <dir>         JSON output directory
```

## Tests

```sh
pnpm test:activity
```
