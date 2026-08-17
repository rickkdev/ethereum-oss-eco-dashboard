#!/usr/bin/env node

import { readFile, writeFile } from "node:fs/promises";
import { activitySummary, deterministicSample } from "./tool-activity-lib.mjs";

const BASE_PATH = "public/tool-activity-v2.json";
const FOCUS_V1_PATH = "public/foundry-hardhat-focus-v1.json";
const FOCUS_V2_PATH = "public/foundry-hardhat-focus-v2.json";
const OUTPUT_PATH = "public/tool-activity-final.json";
const RECOVERY_PATH = "public/tool-activity-all.json";
const RECOVERY_TOOLS = new Set(["Ganache", "Solmate", "thirdweb SDK", "Reth"]);
const SAMPLE_CAP = 100;
const SAMPLE_SEED = "ethereum-report-activity-v2";

const base = JSON.parse(await readFile(BASE_PATH, "utf8"));
const focusV1 = JSON.parse(await readFile(FOCUS_V1_PATH, "utf8"));
const focusV2 = JSON.parse(await readFile(FOCUS_V2_PATH, "utf8"));
const recovery = JSON.parse(await readFile(RECOVERY_PATH, "utf8"));
const recoveryByTool = new Map(recovery.tools.filter((tool) => RECOVERY_TOOLS.has(tool.tool)).map((tool) => [tool.tool, tool]));

const focused = new Map([
  ["Foundry (forge/cast/anvil)", { key: "foundry", evidenceClasses: ["config"] }],
  ["Hardhat", { key: "hardhat", evidenceClasses: ["package"] }],
]);

const tools = base.tools.map((tool) => {
  const override = focused.get(tool.tool);
  if (!override) {
    const recovered = recoveryByTool.get(tool.tool);
    if (!recovered) return tool;
    const source = recovered.sources.find((item) => item.id === "github_code_search");
    const verified = recovered.repositories.filter((repository) => repository.included);
    const repositories = deterministicSample(verified, SAMPLE_CAP, `${SAMPLE_SEED}:${tool.tool}`);
    const summary = activitySummary(repositories, new Date(base.cutoff));
    const primarySource = {
      ...source,
      role: "primary",
      samplingFrame: "standardized_code_search",
      pagesRetrieved: Math.max(...recovered.discovery.map((item) => item.pagesRetrieved ?? 0)),
      searchExhausted: recovered.discovery.every((item) => item.exhausted),
      preSampleVerifiedRepositoryCount: source.verifiedRepositoryCount,
      sampleCap: SAMPLE_CAP,
      sampleSeed: SAMPLE_SEED,
      verifiedRepositoryCount: summary.verifiedRepositories,
      activeRepositoryCount: summary.activeRepositories,
      activityRatePercent: summary.activityRatePercent,
      confidence95: summary.confidence95,
    };
    return {
      ...tool,
      status: "complete",
      measurementStatus: "publishable",
      applicabilityReason: null,
      method: recovered.method,
      evidenceClasses: recovered.evidenceClasses,
      retrievedCandidates: source.retrievedCount,
      verifiedRepositoryCount: summary.verifiedRepositories,
      activeRepositoryCount: summary.activeRepositories,
      observedRatePercent: summary.activityRatePercent,
      publishableRatePercent: summary.activityRatePercent,
      activityRatePercent: summary.activityRatePercent,
      confidence95: summary.confidence95,
      primarySource,
      sources: [primarySource],
      secondarySources: [],
      repositories,
      recoveryMethodology: true,
    };
  }
  const discovery = focusV1.tools[override.key];
  const result = focusV2.tools[override.key];
  return {
    ...tool,
    status: "complete",
    measurementStatus: "publishable",
    applicabilityReason: null,
    method: discovery.method,
    evidenceClasses: override.evidenceClasses,
    retrievedCandidates: discovery.retrievedCandidates,
    analyzedRepositories: result.verifiedRepositoryCount,
    activeRepositories: result.activeRepositoryCount,
    excludedRepositories: discovery.retrievedCandidates - discovery.verifiedRepositoryCount,
    activityRatePercent: result.activityRatePercent,
    verifiedRepositoryCount: result.verifiedRepositoryCount,
    activeRepositoryCount: result.activeRepositoryCount,
    observedRatePercent: result.activityRatePercent,
    publishableRatePercent: result.activityRatePercent,
    confidence95: result.confidence95,
    primarySource: {
      id: "focused_github_code_search",
      method: discovery.method,
      query: discovery.query,
      pagesRetrieved: discovery.pagesRetrieved,
      retrievedCount: discovery.retrievedCandidates,
      preSampleVerifiedRepositoryCount: discovery.verifiedRepositoryCount,
      verifiedRepositoryCount: result.verifiedRepositoryCount,
      activeRepositoryCount: result.activeRepositoryCount,
      activityRatePercent: result.activityRatePercent,
      confidence95: result.confidence95,
      sampleSeed: focusV2.sampleSeed,
      sampleCap: focusV2.sampleSizePerTool,
      complete: true,
    },
    sources: [{
      id: "focused_github_code_search",
      method: discovery.method,
      retrievedCount: discovery.retrievedCandidates,
      verifiedRepositoryCount: result.verifiedRepositoryCount,
      activeRepositoryCount: result.activeRepositoryCount,
      activityRatePercent: result.activityRatePercent,
      confidence95: result.confidence95,
      complete: true,
    }],
    secondarySources: [],
    repositories: result.repositories,
    focusedMethodology: true,
  };
});

const output = {
  ...base,
  schemaVersion: 5,
  version: "final",
  generatedAt: new Date().toISOString(),
  methodology: "Standardized V2 Code Search-family activity cohorts for all 639 tools, with focused ten-page exact-signature reruns, deterministic sampling, and explicit search-depth metadata",
  limitations: [
    ...(base.limitations ?? []),
    "Foundry and Hardhat use newer focused reruns with larger balanced samples; other tools retain their existing V2 cohorts.",
    "Ganache, Solmate, thirdweb SDK, and Reth use targeted ten-page recovery reruns capped at 100 verified repositories with the V2 seed.",
    "Activity rates measure cohort freshness, not market share.",
  ],
  focusedOverrides: ["Foundry (forge/cast/anvil)", "Hardhat"],
  recoveryOverrides: [...RECOVERY_TOOLS],
  tools,
};

await writeFile(OUTPUT_PATH, `${JSON.stringify(output, null, 2)}\n`);
console.log(`Wrote ${OUTPUT_PATH} with ${tools.length} tools`);
