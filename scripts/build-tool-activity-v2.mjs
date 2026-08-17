#!/usr/bin/env node

import { readFile, writeFile } from "node:fs/promises";

import { activitySummary, deterministicSample, measurementStatus } from "./tool-activity-lib.mjs";

const V1_PATH = "public/tool-activity-v1.json";
const V2_PATH = "public/tool-activity-v2.json";
const COMPARISON_PATH = "public/tool-activity-v1-v2-comparison.json";
const SAMPLE_CAP = 100;
const SAMPLE_SEED = "ethereum-report-activity-v2";
const PRIMARY_SOURCE_IDS = new Set(["github_code_search", "github_code_search_git_dependency"]);

function sourceFor(tool) {
  return (tool.sources ?? []).find((source) => PRIMARY_SOURCE_IDS.has(source.id)) ?? null;
}

function repositoriesFor(tool, source) {
  if (!source) return [];
  const hasMultipleSources = (tool.sources?.length ?? 0) > 1;
  return (tool.repositories ?? []).filter((repository) => {
    if (hasMultipleSources) return repository.sourceIds?.includes(source.id);
    return repository.included;
  });
}

function secondarySources(tool) {
  return (tool.sources ?? []).filter((source) => !PRIMARY_SOURCE_IDS.has(source.id));
}

function v2Tool(tool, cutoff) {
  const source = sourceFor(tool);
  if (!source) {
    return {
      rank: tool.rank,
      tool: tool.tool,
      status: "unsupported",
      measurementStatus: "not_applicable",
      applicabilityReason: "No accepted standardized GitHub Code Search usage signature in the V1 measurement window",
      method: "No standardized Code Search cohort",
      evidenceClasses: tool.evidenceClasses ?? [],
      retrievedCandidates: 0,
      verifiedRepositoryCount: 0,
      activeRepositoryCount: 0,
      observedRatePercent: null,
      publishableRatePercent: null,
      confidence95: { low: null, high: null, unit: "percent", method: "Wilson score interval" },
      primarySource: null,
      secondarySources: secondarySources(tool),
      repositories: [],
    };
  }

  const verified = repositoriesFor(tool, source).filter((repository) => repository.included);
  const hasMultipleSources = (tool.sources?.length ?? 0) > 1;
  const sampled = deterministicSample(verified, SAMPLE_CAP, `${SAMPLE_SEED}:${tool.tool}`);
  const calculatedSummary = activitySummary(sampled, cutoff);
  // V1's merged repository objects may contain fields overwritten by a secondary
  // source. In that case the independently calculated source aggregate is the
  // authoritative primary result.
  const summary = hasMultipleSources ? {
    verifiedRepositories: Math.min(source.verifiedRepositoryCount, SAMPLE_CAP),
    activeRepositories: source.verifiedRepositoryCount <= SAMPLE_CAP ? source.activeRepositoryCount : calculatedSummary.activeRepositories,
    activityRatePercent: source.verifiedRepositoryCount <= SAMPLE_CAP ? source.activityRatePercent : calculatedSummary.activityRatePercent,
    confidence95: source.verifiedRepositoryCount <= SAMPLE_CAP ? source.confidence95 : calculatedSummary.confidence95,
  } : calculatedSummary;
  const status = measurementStatus({
    hasSignature: true,
    verifiedRepositoryCount: summary.verifiedRepositories,
    sources: [],
  });
  const primarySource = {
    ...source,
    role: "primary",
    samplingFrame: "standardized_code_search",
    preSampleVerifiedRepositoryCount: source.verifiedRepositoryCount ?? verified.length,
    sampleCap: SAMPLE_CAP,
    sampleSeed: SAMPLE_SEED,
    verifiedRepositoryCount: summary.verifiedRepositories,
    activeRepositoryCount: summary.activeRepositories,
    activityRatePercent: summary.activityRatePercent,
    confidence95: summary.confidence95,
  };

  return {
    rank: tool.rank,
    tool: tool.tool,
    status: "complete",
    measurementStatus: status,
    applicabilityReason: null,
    method: source.id === "github_code_search_git_dependency"
      ? "Exact Git dependency found through GitHub Code Search"
      : tool.method,
    evidenceClasses: tool.evidenceClasses ?? [],
    retrievedCandidates: source.retrievedCount ?? tool.retrievedCandidates ?? 0,
    verifiedRepositoryCount: summary.verifiedRepositories,
    activeRepositoryCount: summary.activeRepositories,
    observedRatePercent: summary.activityRatePercent,
    publishableRatePercent: status === "publishable" ? summary.activityRatePercent : null,
    confidence95: summary.confidence95,
    primarySource,
    sources: [primarySource],
    secondarySources: secondarySources(tool).map((secondary) => ({ ...secondary, role: "secondary_validation" })),
    repositories: hasMultipleSources ? [] : sampled,
  };
}

function intervalsOverlap(left, right) {
  if (left?.low == null || left?.high == null || right?.low == null || right?.high == null) return null;
  return left.low <= right.high && right.low <= left.high;
}

function comparison(v1, v2) {
  const v1Verified = v1.verifiedRepositoryCount ?? v1.analyzedRepositories ?? 0;
  const v2Verified = v2.verifiedRepositoryCount ?? 0;
  const v1Rate = v1.publishableRatePercent ?? v1.observedRatePercent ?? v1.activityRatePercent ?? null;
  const v2Rate = v2.observedRatePercent ?? null;
  const removedMergedSource = (v1.sources?.length ?? 0) > 1;
  const explanation = !v2.primarySource
    ? "V2 has no accepted standardized Code Search cohort"
    : removedMergedSource
      ? "V2 excludes secondary-source repositories from the headline cohort"
      : v2.primarySource.preSampleVerifiedRepositoryCount > SAMPLE_CAP
        ? `V2 applies the deterministic ${SAMPLE_CAP}-repository sample cap`
        : v1.measurementStatus !== v2.measurementStatus
          ? "V2 applies the standardized primary-source publication rules"
          : "Same source family; V2 applies explicit deterministic sampling and source separation";
  return {
    rank: v1.rank,
    tool: v1.tool,
    evidenceClasses: v2.evidenceClasses,
    v1: {
      method: v1.method,
      status: v1.measurementStatus,
      verifiedRepositoryCount: v1Verified,
      activeRepositoryCount: v1.activeRepositoryCount ?? v1.activeRepositories ?? 0,
      ratePercent: v1Rate,
      confidence95: v1.confidence95 ?? null,
      sourceIds: (v1.sources ?? []).map((source) => source.id),
    },
    v2: {
      method: v2.method,
      status: v2.measurementStatus,
      verifiedRepositoryCount: v2Verified,
      activeRepositoryCount: v2.activeRepositoryCount,
      ratePercent: v2Rate,
      confidence95: v2.confidence95,
      sourceIds: v2.primarySource ? [v2.primarySource.id] : [],
    },
    verifiedRepositoryDelta: v2Verified - v1Verified,
    rateDeltaPercentagePoints: v1Rate == null || v2Rate == null ? null : Number((v2Rate - v1Rate).toFixed(2)),
    confidenceIntervalsOverlap: intervalsOverlap(v1.confidence95, v2.confidence95),
    statusChanged: v1.measurementStatus !== v2.measurementStatus,
    removedMergedSource,
    explanation,
  };
}

const v1 = JSON.parse(await readFile(V1_PATH, "utf8"));
const cutoff = new Date(v1.cutoff);
const tools = v1.tools.map((tool) => v2Tool(tool, cutoff));
const v2 = {
  schemaVersion: 4,
  version: "v2",
  derivedFrom: V1_PATH,
  runAt: v1.runAt,
  generatedAt: new Date().toISOString(),
  activityWindowDays: v1.activityWindowDays,
  cutoff: v1.cutoff,
  minimumPublishableRepositories: 30,
  sampleCap: SAMPLE_CAP,
  sampleSeed: SAMPLE_SEED,
  methodology: "One standardized GitHub Code Search-family cohort per tool; exact default-branch verification inherited from V1; deterministic cap of 100 verified repositories; dependency-graph cohorts retained only as secondary validation sources",
  limitations: [
    "V2 is a same-window recalculation of verified V1 repositories, not a new GitHub crawl.",
    "GitHub Code Search is a ranked indexed sample, not a population census.",
    "Evidence classes remain different and should be compared within class when possible.",
    "Secondary dependency-graph cohorts are not merged into headline rates.",
  ],
  tools,
};

const rows = v1.tools.map((tool, index) => comparison(tool, tools[index]));
const comparisonDocument = {
  schemaVersion: 1,
  generatedAt: new Date().toISOString(),
  v1RunAt: v1.runAt,
  v2RunAt: v2.runAt,
  cutoff: v1.cutoff,
  sameMeasurementWindow: true,
  rows,
  summary: {
    totalTools: rows.length,
    statusChanges: rows.filter((row) => row.statusChanged).length,
    mergedSourcesRemoved: rows.filter((row) => row.removedMergedSource).length,
    newlyPublishable: rows.filter((row) => row.v1.status !== "publishable" && row.v2.status === "publishable").length,
    noLongerPublishable: rows.filter((row) => row.v1.status === "publishable" && row.v2.status !== "publishable").length,
    rateChangesAtLeastFivePoints: rows.filter((row) => Math.abs(row.rateDeltaPercentagePoints ?? 0) >= 5).length,
  },
};

await writeFile(V2_PATH, `${JSON.stringify(v2, null, 2)}\n`);
await writeFile(COMPARISON_PATH, `${JSON.stringify(comparisonDocument, null, 2)}\n`);
console.log(`Wrote ${V2_PATH} and ${COMPARISON_PATH}`);
