# Ethereum Developer-Tool Evaluation Metrics Report

## Executive summary

This report documents the repository-activity metrics developed for the 639-tool
Ethereum developer-tool catalog, the discovery and verification methods used,
the V1 and V2 comparison, the lessons from Foundry versus Hardhat, and the next
methodology for estimating adoption and market share.

The central conclusion is that three questions must be measured separately:

1. **Installed-base adoption:** how many applicable projects use a tool?
2. **Cohort activity:** how recently are repositories that use the tool active?
3. **Adoption momentum:** which tools are active or new projects choosing now?

The current 30-day metric answers the second question. It is not a market-share
metric. V2 improves its comparability by using one Code Search-family cohort per
tool and keeping GitHub Dependents data separate. A new active-project universe
is required to answer the first and third questions without tool-specific
discovery bias.

## 1. Original objective

The initial objective was to measure activity in repositories that depend on or
verifiably use each catalog tool.

For a tool with a verified repository cohort, the metric is:

```text
30-day activity rate =
  verified usage repositories with a default-branch commit in the window
  ----------------------------------------------------------------------- × 100
  all verified usage repositories in the measured cohort
```

The measurement run used:

- Run timestamp: `2026-08-04T08:22:39.378Z`
- Shared cutoff: `2026-07-05T08:22:39.378Z`
- Window: 30 days
- Catalog size: 639 tools
- Publication minimum: 30 verified repositories
- Confidence interval: 95% Wilson score interval

Using one cutoff prevents tools collected at different checkpoints from
silently receiving different activity windows.

## 2. Why GitHub Dependents was insufficient

The first discovery method used GitHub's package Dependents pages. The collector
opened every relevant package choice, selected the requested exact package,
followed pagination, and requested the latest default-branch commit for each
dependent repository.

This method works for some conventional packages, but it does not represent the
full Ethereum tooling ecosystem:

- Many tools are detected through configuration files rather than packages.
- Node clients are often deployed through containers, Compose, Helm, or systemd.
- CLIs may appear only in CI workflows or executable invocations.
- Hosted APIs appear through endpoints, SDKs, or provider-specific variables.
- Git dependencies and submodules may not appear in GitHub's package graph.
- Monorepositories can expose multiple packages with different dependent lists.
- GitHub's public Dependents count is approximate and its pagination may expose
  only a subset of the reported population.

A missing Dependents result therefore does not mean that nobody uses a tool. It
usually means the dependency graph cannot observe that form of usage.

The collector was strengthened to require an exact package mapping rather than
silently selecting the largest sibling package in a monorepository. It also
excluded forks, archives, mirrors, disabled repositories, templates, and
vendor-owned repositories.

## 3. Expansion through GitHub Code Search

GitHub Code Search became the primary discovery mechanism because it can find
tool-specific artifacts across public repositories.

### 3.1 Evidence classes

Search and verification were adapted to the type of tool:

- **Package:** exact declarations in `package.json`, `pyproject.toml`,
  `requirements.txt`, `Pipfile`, `Cargo.toml`, `go.mod`, and other supported
  manifests.
- **Configuration:** exact files or distinctive schema fields, such as
  `foundry.toml` or `substreams.yaml`.
- **Container:** official image identifiers in deployment files, excluding
  documentation-only matches.
- **CLI/import:** exact executable invocations, CI usage, plugin declarations,
  or distinctive source imports.
- **Endpoint:** canonical provider endpoint plus its required path or another
  provider-specific identifier.
- **Git dependency:** exact official GitHub repository URLs in supported
  dependency files.

Bare company names, generic `API_KEY` variables, README mentions, and partial
tokens were not accepted as usage evidence.

### 3.2 Candidate discovery

For every accepted signature, the collector could:

1. Search up to ten Code Search pages, subject to GitHub's 1,000-result cap.
2. Run multiple official signatures independently.
3. Union and deduplicate candidate repositories.
4. Fetch repository metadata and the latest default-branch commit.
5. Open the matched file from the current default branch.
6. Verify the exact declaration with a signature-specific parser.

Search results were candidates only. A repository did not enter the metric
until its evidence passed default-branch verification.

### 3.3 Repository exclusions

The verification pipeline rejected:

- Forks
- Archived repositories
- Disabled repositories
- Mirrors
- Templates
- Repositories without a valid default-branch commit
- Vendor-owned repositories
- Documentation-only matches
- Near filenames and partial identifiers
- Search-index results no longer present on the default branch
- Package names outside supported dependency sections

These exclusions favor precision over inflated coverage.

## 4. Exact Git-dependency recovery

After the main Code Search run, many tools still had no accepted cohort even
though they had an official public repository. A recovery pass searched for:

```text
github.com/owner/repository
```

It accepted the match only when it was an actual dependency declaration in:

- `package.json`
- `Cargo.toml`
- `pyproject.toml`
- `requirements.txt`
- `Pipfile`
- `go.mod`
- `foundry.toml`
- `.gitmodules`

The recovery pass checked 278 previously unmeasurable tools. It found verified
repository evidence for 59:

- 2 reached the 30-repository publication threshold.
- 57 remained below the threshold.
- 219 still had no defensible cohort.

This materially improved coverage, but the recovery was initially applied only
to previously unmeasurable tools. That asymmetry became one of the motivations
for V2.

## 5. Evidence audit and publication rules

Package evidence required an official mapping and exact manifest declaration.
Other evidence classes required tool-specific official identifiers and exact
verification.

The research policy used the following audit targets:

- Container, configuration, CLI, and Git-dependency evidence: at least five
  independent verified repositories and at least 90% reviewed precision.
- Endpoint evidence: at least ten independent repositories and at least 95%
  reviewed precision.

Every tool result was assigned one of these states:

- **Publishable:** at least 30 verified repositories.
- **Insufficient evidence:** real verified usage, but fewer than 30 repositories.
- **Not applicable:** no defensible repository-usage signature or no verified
  cohort.
- **Collection error:** the collector failed.
- **Source conflict:** two independently eligible source cohorts had
  non-overlapping confidence intervals.

This distinction prevents a zero observation from being confused with missing
evidence:

- `0 observed in 34` is a measurable zero.
- `Insufficient evidence` is a real but small cohort.
- `Not applicable` means no reliable cohort was established.

## 6. V1 methodology and results

V1 preserved the exploratory approach. It included Code Search cohorts, the Git
dependency recovery cohorts, and GitHub Dependents where it had been collected
and matched successfully. In one case, Hardhat, repositories from Code Search
and Dependents were merged into one headline cohort.

### 6.1 V1 coverage

| Status | Tools |
|---|---:|
| Publishable | 161 |
| Insufficient evidence | 189 |
| Not applicable | 288 |
| Source conflict | 1 |
| Collection error | 0 |
| **Total** | **639** |

### 6.2 V1 sources

| Source | Tools with source |
|---|---:|
| Standard audited GitHub Code Search | 292 |
| Exact Git-dependency Code Search | 59 |
| GitHub Dependency Graph/Dependents | 1 |

V1 contains 12,660 verified repository observations summed across tool cohorts.
This is not a count of 12,660 globally unique projects: one repository can use
multiple tools and therefore appear in multiple cohorts.

### 6.3 V1 evidence distribution

| Evidence class | Tool rows |
|---|---:|
| Package | 277 |
| Git dependency | 59 |
| Container | 6 |
| Configuration | 5 |
| CLI/import | 4 |

The evidence distribution shows why unlike tools should not be interpreted as
though they had identical sampling frames.

## 7. The V1 comparability problem

V1 improved coverage but allowed different discovery systems to affect headline
denominators differently.

The clearest example was Hardhat:

| Hardhat V1 source | Verified | Active | Rate | 95% CI |
|---|---:|---:|---:|---:|
| Code Search | 99 | 4 | 4.04% | 1.58–9.93% |
| GitHub Dependents | 382 | 161 | 42.15% | 37.30–47.15% |

The source intervals do not overlap. The source choice therefore materially
changed the result. Merging both cohorts produced 481 verified repositories, 165
active repositories, and an observed 34.30% rate, but that merged number did not
represent one coherent sampling frame.

Foundry, by comparison, had only its Code Search configuration cohort. Comparing
that directly with Hardhat's merged cohort would conflate tool activity with
source-selection bias.

## 8. V2 methodology

V2 freezes V1 and recalculates the same measurement window with a stricter
source contract.

The versioned files are:

- `public/tool-activity-v1.json`
- `public/tool-activity-v2.json`
- `public/tool-activity-v1-v2-comparison.json`

V2 applies these rules:

1. Use one GitHub Code Search-family primary source per tool.
2. Treat exact Git-dependency search as part of the Code Search family.
3. Preserve exact default-branch verification and repository exclusions.
4. Deterministically cap verified cohorts at 100 repositories using the seed
   `ethereum-report-activity-v2`.
5. Require at least 30 verified repositories to publish a rate.
6. Keep dependency-graph cohorts as secondary validation sources.
7. Never add secondary-source repositories to the V2 headline denominator.

V2 is a same-window recalculation of V1's verified evidence, not a fresh GitHub
crawl. This design isolates methodology changes from changes in repository
activity over time.

## 9. V2 results and V1 comparison

### 9.1 V2 coverage

| Status | Tools |
|---|---:|
| Publishable | 162 |
| Insufficient evidence | 189 |
| Not applicable | 288 |
| Source conflict | 0 |
| Collection error | 0 |
| **Total** | **639** |

V2 contains 12,278 verified repository observations summed across tool cohorts.
The reduction from V1 is caused by source separation, principally removal of
Hardhat's 382 Dependents repositories from the headline cohort.

### 9.2 Comparison summary

| Change | Tools |
|---|---:|
| Measurement-status changes | 1 |
| Merged sources removed | 1 |
| Newly publishable after source separation | 1 |
| No longer publishable | 0 |
| Rate change of at least 5 percentage points | 1 |

The one material change is Hardhat. This is expected: Hardhat was the only V1
row where a secondary Dependents cohort had been merged into the headline.

## 10. Foundry versus Hardhat sense check

### 10.1 Standardized V2 result

| Tool | Verified | Active | 30-day rate | 95% CI |
|---|---:|---:|---:|---:|
| Foundry | 89 | 11 | 12.36% | 7.04–20.79% |
| Hardhat | 99 | 4 | 4.04% | 1.58–9.93% |

Foundry's observed V2 activity rate is approximately 3.1 times Hardhat's, or
8.32 percentage points higher. This is directionally plausible if Foundry has a
fresher active-project base and Hardhat has a larger historical tail of older
projects.

However, the Foundry and Hardhat V2 confidence intervals overlap between 7.04%
and 9.93%. The result is suggestive, not decisive evidence of a true activity
rate difference.

Most importantly, this result does **not** show that Foundry is three times as
popular or has three times the market share. It shows that a larger proportion
of Foundry's verified Code Search cohort was recently active.

### 10.2 Why low activity is not surprising

Public developer-tool cohorts contain:

- Completed projects
- Abandoned projects
- Tutorials and bootcamp exercises
- Hackathon submissions
- Experiments and prototypes
- Generated or AI-assisted projects
- Repositories maintained on slower release cycles

A low 30-day rate is therefore not automatically evidence that a tool is
unhealthy. It may reflect the age and breadth of its installed base. Thirty-day
activity is best treated as cohort freshness, not adoption or market share.

## 11. What the current metrics can and cannot claim

### They can describe

- Activity within a verified, observable public repository cohort
- The size of that verified cohort
- Evidence type and verification method
- Statistical uncertainty within the retrieved cohort
- Differences caused by source selection
- Whether a tool has enough evidence to publish a rate

### They cannot establish

- Total users or installations
- Total private-repository usage
- Download-based adoption
- Market share across all Ethereum projects
- Economic importance of projects
- Whether one tool is more popular solely because its activity rate is higher
- A population census from GitHub Code Search results

GitHub Code Search is ranked and indexed, exposes at most 1,000 results per
query, and excludes private or unindexed usage. The Wilson interval quantifies
binomial uncertainty inside the observed cohort; it does not eliminate search
ranking or coverage bias.

## 12. Recommended next methodology: active Ethereum project universe

To estimate adoption and market share, discovery must begin independently of
the tools being compared.

The next approach should create a shared universe of active Ethereum/EVM
projects and run every applicable tool detector against that same universe.

### 12.1 Use projects, not only dapps

A dapp-only list would omit important parts of the ecosystem. The universe
should include:

- Dapps and protocols
- Smart-contract projects
- Wallets
- Infrastructure and node operations
- Indexers and data services
- SDKs and libraries
- Developer tools
- Explorers
- Security projects

Each project should be assigned a category so tools are compared only with
genuine alternatives.

### 12.2 Project-level deduplication

One organization may maintain separate contract, frontend, SDK, deployment, and
documentation repositories. Counting all of them independently would give
multi-repository organizations disproportionate weight.

The pipeline should:

1. Discover active Ethereum-related repositories without searching for a
   particular tool.
2. Exclude forks, mirrors, templates, archives, vendor examples, and spam.
3. Group repositories belonging to the same product or project.
4. Detect tool usage across every repository in that project.
5. Count the project once in the headline market-share result.
6. Retain repository-level evidence for auditability.

Both project-weighted and repository-weighted results can be published, but
project-weighted share should be the headline.

### 12.3 Define active projects

A single automated commit is weak evidence of a maintained project. The primary
active-project definition should use a 90-day window and require substantive
signals such as:

- Multiple non-trivial commits
- A merged pull request
- A release
- Multiple active contributors
- Recent contract deployment or verified-contract activity
- Recent package publication

Supporting 30-day and 180-day views should be retained for very recent and
slower-moving projects.

### 12.4 Define applicability before market share

Market share must be calculated within categories of substitutable tools:

- Smart-contract frameworks: Foundry, Hardhat, Truffle, Brownie
- Execution clients: Geth, Nethermind, Besu, Erigon, Reth
- Consensus clients: Lighthouse, Prysm, Teku, Nimbus, Lodestar
- RPC providers: Alchemy, Infura, QuickNode, Ankr
- Indexers: The Graph, Envio, Subsquid, SubQuery
- Wallet SDKs, explorers, testing libraries, and other coherent categories

Foundry should not be assigned market share against Infura or OpenZeppelin
because those tools solve different problems and can coexist.

### 12.5 Detect all competitors in the same universe

For Foundry and Hardhat, first identify applicable active smart-contract
projects. Then run both detectors on every project:

- Foundry: exact verified `foundry.toml`
- Hardhat: exact `hardhat.config.*` plus a verified manifest dependency

Report overlap explicitly:

| Cohort | Meaning |
|---|---|
| Foundry only | Verified Foundry, no verified Hardhat |
| Hardhat only | Verified Hardhat, no verified Foundry |
| Both | Verified evidence for both frameworks |
| Neither detected | Applicable project where neither detector succeeded |

This avoids comparing the result counts of two independently ranked searches.

## 13. Future metric family

The final dashboard should separate four metric families.

### 13.1 Installed-base presence

```text
tool presence among applicable projects =
  applicable projects with verified tool evidence
  ------------------------------------------------
  all applicable projects in the shared universe
```

This describes the observable installed base. Because projects can use multiple
tools, presence percentages may overlap.

### 13.2 Active market share

```text
active tool share =
  active applicable projects using the tool
  ------------------------------------------
  active projects using any compared tool
```

The dashboard must also show exclusive and multi-tool shares so overlap is not
hidden.

### 13.3 New-adoption momentum

```text
new-adoption share =
  projects first adding the tool during the period
  -------------------------------------------------
  all new tool adoptions in the comparison category
```

Measure new adoption over 30, 90, and 180 days where commit history supports a
reliable first-observed date.

Additional momentum signals should include:

- Tool additions and removals
- Foundry-to-Hardhat and Hardhat-to-Foundry migrations
- Projects adding both tools
- Active-project growth
- Share among newly created projects

### 13.4 Cohort activity

Retain V2's current metric under a precise name:

> 30-Day Activity Rate of Verified Usage Repositories

Also show 90-day and 180-day rates, verified sample size, evidence class, and
Wilson interval. This remains a freshness metric rather than market share.

## 14. Dashboard recommendation

The reporting structure should be:

1. **Active project adoption:** project-weighted presence and active share within
   each comparable category.
2. **Tool overlap:** exclusive use, combined use, and neither detected.
3. **Adoption momentum:** new adoption and migration direction.
4. **Repository-cohort activity:** current V2 30/90/180-day freshness metrics.
5. **Methodology audit:** evidence class, sample size, source coverage,
   confidence interval, completeness, and rejection reasons.
6. **V1 versus V2 appendix:** retained to demonstrate the effect of source bias,
   especially the Hardhat case.

V1 should remain an audit artifact rather than an alternative current ranking.
V2 should remain the primary repository-cohort activity metric until the shared
active-project universe is ready.

## 15. Implementation sequence for the new approach

1. Define Ethereum/EVM inclusion and spam-exclusion rules.
2. Build candidate projects from tool-independent sources.
3. Calculate 30/90/180-day activity signals.
4. Group repositories into canonical projects.
5. Assign project categories and applicable comparison sets.
6. Run every accepted tool detector against every applicable project.
7. Record exact evidence URLs and detector versions.
8. Calculate installed-base presence, active share, overlap, and new adoption.
9. Audit the largest categories and unexpected detector results manually.
10. Add the active-project adoption dashboard without replacing V2 activity.

## 16. Final interpretation

The repository work established a defensible method for answering:

> Among public repositories with verified evidence of a tool, what proportion
> was recently active?

It also demonstrated why repository discovery must not be mistaken for market
share. The Hardhat result showed that Code Search and GitHub Dependents can
produce sharply different cohorts and activity rates. V2 resolves the immediate
comparison problem by standardizing the headline source and separating
secondary evidence.

The next phase should answer the broader adoption question by reversing the
pipeline: first construct one independent universe of active Ethereum projects,
then detect every comparable tool inside that same universe. That shared
denominator is the foundation required for credible market-share and adoption
momentum metrics.
