#!/usr/bin/env node

import { readFile, writeFile } from "node:fs/promises";
import process from "node:process";

import { activitySummary, measurementStatus } from "./tool-activity-lib.mjs";

const DEFAULT_FILES = [
  "public/tool-activity-all.json",
  "public/tool-activity-first-100.json",
  "public/tool-activity-first-50.json",
];

function parseCsv(source) {
  const records = []; let row = []; let field = ""; let quoted = false;
  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (character === '"') { if (quoted && source[index + 1] === '"') { field += '"'; index += 1; } else quoted = !quoted; }
    else if (character === "," && !quoted) { row.push(field); field = ""; }
    else if ((character === "\n" || character === "\r") && !quoted) { if (character === "\r" && source[index + 1] === "\n") index += 1; row.push(field); if (row.some(Boolean)) records.push(row); row = []; field = ""; }
    else field += character;
  }
  const [header, ...rows] = records;
  return rows.map((values) => Object.fromEntries(header.map((key, index) => [key, values[index] ?? ""])));
}

async function dependencyGraphData(row, cutoff) {
  if (!row || !row.numbers_from_repo || !row.package_measured || row.package_measured === "not-applicable") return null;
  const [owner, repository] = row.numbers_from_repo.split("/");
  if (!owner || !repository) return null;
  try {
    const document = JSON.parse(await readFile(`data/dependent-activity/${owner}__${repository}.json`, "utf8"));
    if (document.error || document.selectedPackage?.name?.toLowerCase() !== row.package_measured.toLowerCase()) return null;
    const repositories = document.dependents.filter((item) => item.status === "ok").map((item) => ({
      fullName: item.fullName,
      url: item.url,
      included: true,
      active: Boolean(item.lastCommit && new Date(item.lastCommit) >= cutoff),
      latestDefaultBranchCommitAt: item.lastCommit,
      latestDefaultBranchCommitUrl: item.lastCommitUrl,
      sourceIds: ["github_dependency_graph"],
    }));
    const summary = activitySummary(repositories, cutoff);
    return { repositories, source: { id: "github_dependency_graph", method: `GitHub Dependents exact package: ${row.package_measured}`, reportedCount: document.selectedPackage.repositoryCount, retrievedCount: document.discoveredDependentCount, verifiedRepositoryCount: summary.verifiedRepositories, activeRepositoryCount: summary.activeRepositories, activityRatePercent: summary.activityRatePercent, confidence95: summary.confidence95, complete: document.discoveredDependentCount >= document.selectedPackage.repositoryCount } };
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    throw error;
  }
}

function mergedRepositories(left, right) {
  const repositories = new Map();
  for (const [sourceId, rows] of [["github_code_search", left], ["github_dependency_graph", right]]) for (const repository of rows) {
    if (!repository.included) continue;
    const key = repository.fullName.toLowerCase();
    const existing = repositories.get(key);
    repositories.set(key, existing ? { ...existing, ...repository, active: existing.active || repository.active, sourceIds: [...new Set([...(existing.sourceIds ?? []), ...(repository.sourceIds ?? []), sourceId])] } : { ...repository, sourceIds: [...new Set([...(repository.sourceIds ?? []), sourceId])] });
  }
  return [...repositories.values()];
}

async function migrateTool(tool, catalogRow, cutoff) {
  let verifiedRepositoryCount = tool.verifiedRepositoryCount ?? tool.analyzedRepositories ?? 0;
  let activeRepositoryCount = tool.activeRepositoryCount ?? tool.activeRepositories ?? 0;
  const fallbackSource = tool.status === "complete" ? {
    id: "github_code_search",
    method: "GitHub code search with exact default-branch verification",
    reportedCount: tool.discovery?.reduce((sum, item) => sum + (item.reportedMatches ?? 0), 0) ?? 0,
    retrievedCount: tool.retrievedCandidates ?? 0,
    verifiedRepositoryCount,
    activeRepositoryCount,
    activityRatePercent: tool.activityRatePercent,
    confidence95: tool.confidence95,
    complete: tool.discovery?.every((item) => !item.incomplete) ?? false,
  } : null;
  let sources = tool.sources ?? (fallbackSource ? [fallbackSource] : []);
  let repositories = tool.repositories;
  const dependencyGraph = await dependencyGraphData(catalogRow, cutoff);
  if (dependencyGraph) {
    sources = [...sources.filter((source) => source.id !== dependencyGraph.source.id), dependencyGraph.source];
    repositories = mergedRepositories(tool.repositories ?? [], dependencyGraph.repositories);
    const summary = activitySummary(repositories, cutoff);
    verifiedRepositoryCount = summary.verifiedRepositories;
    activeRepositoryCount = summary.activeRepositories;
    tool = { ...tool, analyzedRepositories: verifiedRepositoryCount, activeRepositories: activeRepositoryCount, activityRatePercent: summary.activityRatePercent, observedRatePercent: summary.activityRatePercent, confidence95: summary.confidence95 };
  }
  const nextStatus = measurementStatus({
    hasSignature: tool.status !== "unsupported",
    collectionError: tool.status === "error" ? tool.error ?? "Collection failed" : null,
    verifiedRepositoryCount,
    sources,
  });
  return {
    ...tool,
    measurementStatus: nextStatus,
    applicabilityReason: nextStatus === "not_applicable" ? tool.unsupportedReason ?? "No defensible repository-usage signature" : null,
    verifiedRepositoryCount,
    activeRepositoryCount,
    observedRatePercent: tool.observedRatePercent ?? tool.activityRatePercent ?? null,
    publishableRatePercent: nextStatus === "publishable" ? tool.activityRatePercent : null,
    sources,
    sourceConflict: nextStatus === "source_conflict",
    repositories,
  };
}

const catalog = new Map(parseCsv(await readFile("public/dev-tooling-list.csv", "utf8")).map((row) => [row.Tool, row]));

for (const file of process.argv.slice(2).length ? process.argv.slice(2) : DEFAULT_FILES) {
  try {
    const document = JSON.parse(await readFile(file, "utf8"));
    const migrated = {
      ...document,
      schemaVersion: 3,
      minimumPublishableRepositories: 30,
      methodology: "audited tool-specific signatures; exact default-branch verification; explicit publication threshold and source confidence checks",
      limitations: [
        "GitHub code search and dependency graph rows are observable public samples, not population censuses.",
        "Evidence classes represent different forms of repository usage and are labeled in the dashboard.",
        "Percentages describe verified repositories analyzed, not every user of the tool.",
      ],
      tools: await Promise.all((document.tools ?? []).map((tool) => migrateTool(tool, catalog.get(tool.tool), new Date(document.cutoff)))),
    };
    await writeFile(file, `${JSON.stringify(migrated, null, 2)}\n`);
    console.log(`Migrated ${file}`);
  } catch (error) {
    if (error?.code === "ENOENT") continue;
    throw error;
  }
}
