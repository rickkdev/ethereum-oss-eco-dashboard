#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";

import { activitySummary, declaresHardhat, deterministicSample, exclusionReason } from "./tool-activity-lib.mjs";

const API_VERSION = "2022-11-28";
const PAGE_SIZE = 100;
const PAGE_LIMIT = Number(process.env.FOCUS_PAGE_LIMIT ?? 10);
const WINDOW_DAYS = 30;
const V2_SAMPLE_CAP = 500;
const V2_SEED = "foundry-hardhat-focus-v2";
const OUTPUT_V1 = "public/foundry-hardhat-focus-v1.json";
const OUTPUT_V2 = "public/foundry-hardhat-focus-v2.json";

if (!Number.isInteger(PAGE_LIMIT) || PAGE_LIMIT < 1 || PAGE_LIMIT > 10) throw new Error("FOCUS_PAGE_LIMIT must be between 1 and 10");

const specs = {
  foundry: {
    query: "filename:foundry.toml",
    evidenceClass: "config",
    method: "Exact foundry.toml on the default branch",
    vendorOwners: new Set(["foundry-rs"]),
  },
  hardhat: {
    query: '"hardhat" filename:package.json',
    evidenceClass: "package",
    method: 'Exact plain "hardhat" dependency in package.json',
    vendorOwners: new Set(["nomicfoundation"]),
  },
};

function token() {
  if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN;
  return execFileSync("gh", ["auth", "token"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
}

const wait = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));
const headers = (auth) => ({ Accept: "application/vnd.github+json", Authorization: `Bearer ${auth}`, "X-GitHub-Api-Version": API_VERSION, "User-Agent": "ethereum-report-foundry-hardhat-focus" });

async function request(url, auth, options = {}) {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const response = await fetch(url, { ...options, headers: { ...headers(auth), ...options.headers } });
    if (response.ok) return response;
    if (response.status === 403 || response.status === 429) {
      const reset = Number(response.headers.get("x-ratelimit-reset")) * 1_000;
      const delay = response.headers.get("x-ratelimit-remaining") === "0" && reset > Date.now()
        ? reset - Date.now() + 1_500
        : 10_000 * (attempt + 1);
      await wait(Math.max(1_000, delay));
      continue;
    }
    throw new Error(`${response.status} ${response.statusText}: ${url}`);
  }
  throw new Error("GitHub request retry limit reached");
}

async function search(tool, auth) {
  const spec = specs[tool];
  const repositories = new Map();
  let reportedCount = 0; let incomplete = false; let pagesRetrieved = 0; let exhausted = false;
  for (let page = 1; page <= PAGE_LIMIT; page += 1) {
    const params = new URLSearchParams({ q: spec.query, per_page: String(PAGE_SIZE), page: String(page) });
    const response = await request(`https://api.github.com/search/code?${params}`, auth);
    const payload = await response.json();
    reportedCount = payload.total_count; incomplete ||= payload.incomplete_results; pagesRetrieved = page;
    for (const item of payload.items) {
      const key = item.repository.full_name.toLowerCase();
      const candidate = repositories.get(key) ?? {
        fullName: item.repository.full_name,
        owner: item.repository.owner.login,
        name: item.repository.name,
        url: item.repository.html_url,
        matches: [],
      };
      candidate.matches.push({ path: item.path, htmlUrl: item.html_url });
      repositories.set(key, candidate);
    }
    console.log(`  ${tool}: page ${page}/${PAGE_LIMIT}, ${repositories.size} unique candidates`);
    if (payload.items.length < PAGE_SIZE) { exhausted = true; break; }
    if (page < PAGE_LIMIT) await wait(6_200);
  }
  return { tool, query: spec.query, reportedCount, incomplete, pagesRetrieved, exhausted, candidates: [...repositories.values()] };
}

async function metadata(candidates, auth) {
  const output = [];
  for (let start = 0; start < candidates.length; start += 50) {
    const batch = candidates.slice(start, start + 50);
    const fields = batch.map((repo, index) => `r${index}:repository(owner:${JSON.stringify(repo.owner)},name:${JSON.stringify(repo.name)}){url isFork isArchived isDisabled isMirror isTemplate defaultBranchRef{name target{... on Commit{committedDate url}}}}`).join("\n");
    const response = await request("https://api.github.com/graphql", auth, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: `query{${fields}}` }),
    });
    const payload = await response.json();
    if (payload.errors) throw new Error(payload.errors.map((error) => error.message).join("; "));
    output.push(...batch.map((candidate, index) => ({ candidate, metadata: payload.data[`r${index}`] })));
  }
  return output;
}

async function raw(candidate, branch, filePath) {
  const encoded = filePath.split("/").map(encodeURIComponent).join("/");
  const url = `https://raw.githubusercontent.com/${candidate.owner}/${candidate.name}/${encodeURIComponent(branch)}/${encoded}`;
  const response = await fetch(url, { headers: { "User-Agent": "ethereum-report-foundry-hardhat-focus" } });
  return response.ok ? { url, text: await response.text() } : null;
}

function hardhatPackageAudit(document) {
  const dependencyFields = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"];
  const keys = dependencyFields.flatMap((field) => Object.keys(document?.[field] ?? {}));
  return {
    declaresPlainHardhat: declaresHardhat(document),
    hardhatRelatedPackages: [...new Set(keys.filter((key) => key.toLowerCase().includes("hardhat")))].sort(),
  };
}

async function verify(tool, candidate, meta) {
  const spec = specs[tool];
  const filtered = spec.vendorOwners.has(candidate.owner.toLowerCase()) ? "vendor_owned" : exclusionReason(meta);
  if (filtered) return { fullName: candidate.fullName, url: candidate.url, included: false, exclusionReason: filtered };
  const branch = meta.defaultBranchRef.name;
  const auditPackages = new Set();
  for (const match of candidate.matches) {
    const basename = match.path.split("/").at(-1);
    if (tool === "foundry" && basename !== "foundry.toml") continue;
    if (tool === "hardhat" && basename !== "package.json") continue;
    const file = await raw(candidate, branch, match.path);
    if (!file) continue;
    if (tool === "foundry") return result(true, file.url);
    try {
      const audit = hardhatPackageAudit(JSON.parse(file.text));
      for (const packageName of audit.hardhatRelatedPackages) auditPackages.add(packageName);
      if (audit.declaresPlainHardhat) return result(true, file.url, [...auditPackages]);
    } catch {}
  }
  return result(false, null, [...auditPackages]);

  function result(included, evidence, hardhatRelatedPackages = []) {
    const commitAt = meta.defaultBranchRef.target.committedDate;
    return {
      fullName: candidate.fullName,
      url: candidate.url,
      included,
      latestDefaultBranchCommitAt: commitAt,
      latestDefaultBranchCommitUrl: meta.defaultBranchRef.target.url,
      evidence,
      evidenceClass: spec.evidenceClass,
      signatureId: tool === "hardhat" ? "plain-hardhat-package" : "foundry-config",
      hardhatRelatedPackages,
      exclusionReason: included ? null : "exact_signature_not_verified",
    };
  }
}

async function mapConcurrent(items, limit, callback) {
  const output = new Array(items.length); let cursor = 0; let completed = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      output[index] = await callback(items[index]);
      completed += 1;
      if (completed % 100 === 0 || completed === items.length) console.log(`  verified ${completed}/${items.length}`);
    }
  }));
  return output;
}

function summarizeTool(tool, discovery, repositories, cutoff) {
  const dated = repositories.map((repository) => ({
    ...repository,
    active: repository.included && new Date(repository.latestDefaultBranchCommitAt) >= cutoff,
  }));
  const summary = activitySummary(dated, cutoff);
  const pluginOnlyCandidates = tool === "hardhat"
    ? dated.filter((repo) => !repo.included && repo.hardhatRelatedPackages?.some((name) => name !== "hardhat")).length
    : 0;
  return {
    tool,
    method: specs[tool].method,
    query: discovery.query,
    reportedMatches: discovery.reportedCount,
    pagesRetrieved: discovery.pagesRetrieved,
    retrievedCandidates: discovery.candidates.length,
    searchIncomplete: discovery.incomplete,
    searchExhausted: discovery.exhausted,
    verifiedRepositoryCount: summary.verifiedRepositories,
    activeRepositoryCount: summary.activeRepositories,
    inactiveRepositoryCount: summary.inactiveRepositories,
    activityRatePercent: summary.activityRatePercent,
    confidence95: summary.confidence95,
    pluginOnlyCandidates,
    repositories: dated,
  };
}

function sampleTool(result, size, cutoff) {
  const verified = result.repositories.filter((repository) => repository.included);
  const sample = deterministicSample(verified, size, `${V2_SEED}:${result.tool}`);
  const summary = activitySummary(sample, cutoff);
  return {
    tool: result.tool,
    method: result.method,
    sampleSeed: V2_SEED,
    sampleSize: size,
    sourceVerifiedRepositoryCount: verified.length,
    verifiedRepositoryCount: summary.verifiedRepositories,
    activeRepositoryCount: summary.activeRepositories,
    activityRatePercent: summary.activityRatePercent,
    confidence95: summary.confidence95,
    repositories: sample,
  };
}

function comparison(foundry, hardhat) {
  const foundryNames = new Set(foundry.repositories.map((repository) => repository.fullName.toLowerCase()));
  const shared = hardhat.repositories.filter((repository) => foundryNames.has(repository.fullName.toLowerCase()));
  return {
    activityRateDeltaPercentagePoints: Number((foundry.activityRatePercent - hardhat.activityRatePercent).toFixed(2)),
    foundryToHardhatActivityRatio: hardhat.activityRatePercent === 0 ? null : Number((foundry.activityRatePercent / hardhat.activityRatePercent).toFixed(3)),
    sharedRepositoryCount: shared.length,
    sharedRepositories: shared.map((repository) => repository.fullName),
  };
}

const auth = token();
const runAt = new Date();
const cutoff = new Date(runAt.getTime() - WINDOW_DAYS * 86_400_000);
const results = {};

for (const tool of ["foundry", "hardhat"]) {
  console.log(`\nDiscovering ${tool}`);
  const discovery = await search(tool, auth);
  console.log(`Fetching metadata for ${discovery.candidates.length} ${tool} candidates`);
  const pairs = await metadata(discovery.candidates, auth);
  const repositories = await mapConcurrent(pairs, 16, ({ candidate, metadata: meta }) => verify(tool, candidate, meta));
  results[tool] = summarizeTool(tool, discovery, repositories, cutoff);
  await writeFile(OUTPUT_V1, `${JSON.stringify({ schemaVersion: 1, runAt: runAt.toISOString(), cutoff: cutoff.toISOString(), activityWindowDays: WINDOW_DAYS, methodology: "Independent focused discovery: exact Foundry config versus exact plain Hardhat package dependency", tools: results }, null, 2)}\n`);
}

const v1 = {
  schemaVersion: 1,
  version: "focused-v1",
  runAt: runAt.toISOString(),
  cutoff: cutoff.toISOString(),
  activityWindowDays: WINDOW_DAYS,
  methodology: "Independent focused discovery: exact Foundry config versus exact plain Hardhat package dependency",
  limitations: ["The two tools use their canonical but different evidence classes.", "GitHub Code Search is ranked and capped at 1,000 results per query."],
  tools: results,
  comparison: comparison(results.foundry, results.hardhat),
};

const balancedSize = Math.min(V2_SAMPLE_CAP, results.foundry.verifiedRepositoryCount, results.hardhat.verifiedRepositoryCount);
const v2Foundry = sampleTool(results.foundry, balancedSize, cutoff);
const v2Hardhat = sampleTool(results.hardhat, balancedSize, cutoff);
const v2 = {
  schemaVersion: 1,
  version: "focused-v2",
  runAt: runAt.toISOString(),
  cutoff: cutoff.toISOString(),
  activityWindowDays: WINDOW_DAYS,
  methodology: "Equal-size deterministic samples from the focused exact-signature V1 cohorts",
  sampleSizePerTool: balancedSize,
  sampleCap: V2_SAMPLE_CAP,
  sampleSeed: V2_SEED,
  limitations: ["Equal sample sizes improve activity-rate comparability but do not estimate market share.", "The candidate universe remains based on tool-specific Code Search queries."],
  tools: { foundry: v2Foundry, hardhat: v2Hardhat },
  comparison: comparison(v2Foundry, v2Hardhat),
};

await writeFile(OUTPUT_V1, `${JSON.stringify(v1, null, 2)}\n`);
await writeFile(OUTPUT_V2, `${JSON.stringify(v2, null, 2)}\n`);
console.log(`\nWrote ${OUTPUT_V1} and ${OUTPUT_V2}`);
