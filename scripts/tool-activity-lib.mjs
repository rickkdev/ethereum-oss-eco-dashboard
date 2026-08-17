import { createHash } from "node:crypto";

export const MINIMUM_PUBLISHABLE_REPOSITORIES = 30;

export function normalizeRepository(fullName) {
  const match = fullName.match(/^([^/]+)\/([^/]+)$/);
  if (!match) throw new Error(`Invalid repository name: ${fullName}`);
  return { owner: match[1], name: match[2], fullName };
}

export function deterministicSample(items, size, seed) {
  return [...items]
    .map((item) => ({
      item,
      score: createHash("sha256").update(`${seed}:${item.fullName}`).digest("hex"),
    }))
    .sort((a, b) => a.score.localeCompare(b.score))
    .slice(0, size)
    .map(({ item }) => item);
}

export function wilsonInterval(successes, total, z = 1.959963984540054) {
  if (total === 0) return { low: null, high: null };
  const proportion = successes / total;
  const z2 = z * z;
  const denominator = 1 + z2 / total;
  const center = (proportion + z2 / (2 * total)) / denominator;
  const margin =
    (z * Math.sqrt((proportion * (1 - proportion) + z2 / (4 * total)) / total)) /
    denominator;
  return { low: center - margin, high: center + margin };
}

export function activitySummary(records, cutoff) {
  const included = records.filter((record) => record.included);
  const active = included.filter(
    (record) => record.latestDefaultBranchCommitAt && new Date(record.latestDefaultBranchCommitAt) >= cutoff
  );
  const interval = wilsonInterval(active.length, included.length);
  return {
    verifiedRepositories: included.length,
    activeRepositories: active.length,
    inactiveRepositories: included.length - active.length,
    activityRate: included.length ? active.length / included.length : null,
    activityRatePercent: included.length
      ? Number(((active.length / included.length) * 100).toFixed(2))
      : null,
    confidence95: {
      low: interval.low === null ? null : Number((interval.low * 100).toFixed(2)),
      high: interval.high === null ? null : Number((interval.high * 100).toFixed(2)),
      unit: "percent",
      method: "Wilson score interval",
    },
  };
}

export function confidenceIntervalsOverlap(left, right) {
  if (left?.low == null || left?.high == null || right?.low == null || right?.high == null) return true;
  return left.low <= right.high && right.low <= left.high;
}

export function hasSourceConflict(sources, minimum = MINIMUM_PUBLISHABLE_REPOSITORIES) {
  const eligible = sources.filter((source) =>
    source.verifiedRepositoryCount >= minimum &&
    source.confidence95?.low != null &&
    source.confidence95?.high != null
  );
  return eligible.some((source, index) =>
    eligible.slice(index + 1).some((other) => !confidenceIntervalsOverlap(source.confidence95, other.confidence95))
  );
}

export function measurementStatus({
  hasSignature,
  collectionError,
  verifiedRepositoryCount,
  sources = [],
  minimum = MINIMUM_PUBLISHABLE_REPOSITORIES,
}) {
  if (!hasSignature) return "not_applicable";
  if (collectionError) return "collection_error";
  if (hasSourceConflict(sources, minimum)) return "source_conflict";
  if (verifiedRepositoryCount < minimum) return "insufficient_evidence";
  return "publishable";
}

export function displayActivityRate(activeRepositoryCount, verifiedRepositoryCount, activityRatePercent) {
  if (verifiedRepositoryCount < MINIMUM_PUBLISHABLE_REPOSITORIES) return "Insufficient evidence";
  if (activeRepositoryCount === 0) return `0 observed in ${verifiedRepositoryCount.toLocaleString()}`;
  return `${activityRatePercent.toFixed(2)}%`;
}

export function nearestPackageJsonPaths(configPath) {
  const parts = configPath.split("/").slice(0, -1);
  const paths = [];
  while (parts.length) {
    paths.push(`${parts.join("/")}/package.json`);
    parts.pop();
  }
  paths.push("package.json");
  return [...new Set(paths)];
}

export function declaresHardhat(packageJson) {
  return ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"].some(
    (field) => packageJson?.[field] && Object.hasOwn(packageJson[field], "hardhat")
  );
}

export function matchesExactToken(text, value) {
  const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[\\s'\"=:,@/])${escaped}($|[\\s'\",:@/])`, "m").test(text);
}

export function hasExactBasename(filePath, allowedNames) {
  return allowedNames.includes(filePath.split("/").at(-1));
}

export function declaresGitDependency(filePath, text, repositoryName) {
  const basename = filePath.split("/").at(-1);
  const wanted = `github.com/${repositoryName}`.toLowerCase();
  if (basename === "package.json") {
    try {
      const document = JSON.parse(text);
      return ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"].some((field) =>
        Object.values(document[field] ?? {}).some((value) => typeof value === "string" && value.toLowerCase().includes(wanted))
      );
    } catch { return false; }
  }
  if (!["Cargo.toml", "pyproject.toml", "requirements.txt", "Pipfile", "go.mod", "foundry.toml", ".gitmodules"].includes(basename)) return false;
  return text.split(/\r?\n/).some((line) => {
    const normalized = line.trim().toLowerCase();
    if (!normalized.includes(wanted) || normalized.startsWith("#")) return false;
    if (basename === "go.mod") return /^(require\s+|replace\s+|github\.com\/)/.test(normalized);
    if (basename === ".gitmodules") return /^url\s*=/.test(normalized);
    if (basename === "requirements.txt") return !normalized.startsWith("-");
    return normalized.includes("=") || normalized.includes("git+") || normalized.includes("git =");
  });
}

export function exclusionReason(metadata) {
  if (!metadata) return "metadata_unavailable";
  if (metadata.isFork) return "fork";
  if (metadata.isArchived) return "archived";
  if (metadata.isDisabled) return "disabled";
  if (metadata.isMirror) return "mirror";
  if (metadata.isTemplate) return "template";
  if (!metadata.defaultBranchRef?.target?.committedDate) return "no_default_branch_commit";
  return null;
}
