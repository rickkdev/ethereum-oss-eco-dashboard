# Dependent repository activity collector

The collector accepts GitHub repositories with an optional exact package name.
For each repository it:

1. opens GitHub's Dependents page in Google Chrome;
2. checks every package in the package dropdown;
3. selects the requested exact package (falling back to the largest package only
   for legacy inputs without a package name);
4. follows every Dependents pagination page;
5. excludes forks, archives, disabled repositories, mirrors, templates, and
   vendor-owned repositories;
6. requests the latest default-branch commit for every remaining repository;
7. writes one JSON file per source repository plus `run-summary.json`.

## Run

Create a fine-grained GitHub token with public repository Contents read access,
then pass repository URLs directly:

```sh
GITHUB_TOKEN=github_pat_... pnpm dependents -- \
  'https://github.com/foundry-rs/foundry|foundry-config' \
  'https://github.com/NomicFoundation/hardhat|hardhat'
```

Or use a newline-delimited input file:

```sh
GITHUB_TOKEN=github_pat_... pnpm dependents -- \
  --input scripts/dependent-repos.example.txt \
  --output data/dependent-activity
```

Use `--headed` to watch Chrome and `--max-dependents 10` for a short test.
Set `CHROME_PATH` if Google Chrome is installed somewhere other than the default
macOS path.

Authentication is optional for very small public tests, but GitHub's anonymous
REST API allowance is normally insufficient for a full run. Partial JSON is
checkpointed after every 25 commit lookups and again when each tool completes.

Input-file lines use the same `owner/repository|package-name` form. The exact
package is important for monorepositories: activity for one package must not be
silently attributed to whichever sibling happens to have the largest count.

The Dependents count is approximate and the web page only reports public
repositories. `discoveredDependentCount` records how many rows the collector
actually found, while `selectedPackage.repositoryCount` preserves GitHub's
displayed estimate.
