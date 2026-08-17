# Plan: improve repository-activity coverage

The strict first-100 methodology favors precision, but it leaves hosted services
and operational tools without a measurable cohort. The next iteration should
retain exact default-branch verification while using evidence appropriate to
each tool category.

## 1. Expand discovery without weakening verification

- Search up to ten GitHub code-search pages per signature instead of only the
  first ranked page.
- Run multiple official signatures independently, then union and deduplicate
  repositories before calculating activity.
- Deterministically sample oversized candidate sets so reruns remain comparable.
- Continue excluding forks, archives, mirrors, templates, disabled repositories,
  vendor-owned repositories, documentation-only matches, and near signatures.

## 2. Use category-specific evidence

- **Libraries and SDKs:** exact direct declarations in npm, PyPI, Cargo, Go,
  Maven/Gradle, NuGet, and other supported manifests.
- **Node clients and self-hosted infrastructure:** official container images,
  Helm chart values, Compose services, systemd units, executable invocations,
  and distinctive configuration keys.
- **Hosted RPC and data APIs:** canonical endpoint host plus required path shape,
  official SDK packages, or provider-specific configuration variables. Bare
  company names and generic `API_KEY` variables never qualify.
- **Indexers and generators:** distinctive config schemas, manifests, generated
  project metadata, and official runtime packages.
- **CLI and developer applications:** CI invocations, install manifests, plugin
  declarations, and configuration files rather than README mentions.

## 3. Audit and presentation rules

- Package evidence requires an official package mapping and exact declaration.
- Container/config/CLI signatures require at least five independent verified
  repositories and at least 90% precision in the reviewed sample.
- Endpoint signatures require at least ten independent verified repositories
  and at least 95% reviewed precision.
- Save official sources, sample verdicts, precision, rejection reasons, evidence
  URLs, signature IDs, and evidence classes in the audit JSON.
- Keep one dashboard ranking, but show evidence class, verified sample size, and
  Wilson confidence interval so unlike cohorts are not presented as identical.

## 4. Full-catalog rollout

1. Run the current exact package methodology across all 639 catalog rows with a
   shared 30-day cutoff and checkpoint after every tool.
2. Preserve N/A for rows without an accepted signature; never manufacture a
   percentage merely to increase coverage.
3. Add paginated and category-specific signatures in category batches, rerunning
   only affected tools during research.
4. Recompute the full catalog from one fresh cutoff after the expanded signature
   registry passes audit, then compare coverage and rate changes with the strict
   baseline.

GitHub code search is an indexed sample rather than a population census. These
metrics describe activity among repositories with verified visible evidence,
not the total population of tool users.
