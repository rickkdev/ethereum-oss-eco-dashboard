#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";

import {
  activitySummary,
  declaresHardhat,
  deterministicSample,
  exclusionReason,
  nearestPackageJsonPaths,
  normalizeRepository,
} from "./tool-activity-lib.mjs";

const API_VERSION = "2022-11-28";
const SEARCH_PAGE_SIZE = 100;
const SEARCH_RESULT_LIMIT = 1_000;
const DEFAULT_QUERIES = {
  foundry: "filename:foundry.toml",
  hardhat:
    "filename:hardhat.config.ts OR filename:hardhat.config.js OR filename:hardhat.config.cjs OR filename:hardhat.config.mjs",
};

function usage(message) {
  if (message) console.error(`Error: ${message}\n`);
  console.error(`Usage: pnpm activity-benchmark -- [options]

Options:
  --sample-size <n>      Verified-sample target per tool (default: 1000)
  --candidate-pages <n>  Search pages per tool, 1-10 (default: 10)
  --window-days <n>      Activity window in days (default: 30)
  --seed <text>          Deterministic sampling seed (default: ethereum-report-v1)
  --output <dir>         Output directory (default: data/tool-activity)
  --help                 Show this help

Uses GITHUB_TOKEN when set, otherwise the authenticated GitHub CLI token.`);
  process.exit(message ? 1 : 0);
}

function parseArgs(argv) {
  const options = {
    sampleSize: 1_000,
    candidatePages: 10,
    windowDays: 30,
    seed: "ethereum-report-v1",
    output: "data/tool-activity",
  };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--") continue;
    if (argument === "--help") usage();
    if (argument === "--sample-size") options.sampleSize = Number(argv[++index]);
    else if (argument === "--candidate-pages") options.candidatePages = Number(argv[++index]);
    else if (argument === "--window-days") options.windowDays = Number(argv[++index]);
    else if (argument === "--seed") options.seed = argv[++index];
    else if (argument === "--output") options.output = argv[++index];
    else if (argument.startsWith("--")) usage(`Unknown option: ${argument}`);
  }
  for (const [name, value] of [["sample-size", options.sampleSize], ["window-days", options.windowDays]]) {
    if (!Number.isInteger(value) || value < 1) usage(`--${name} must be a positive integer`);
  }
  if (!Number.isInteger(options.candidatePages) || options.candidatePages < 1 || options.candidatePages > 10) {
    usage("--candidate-pages must be between 1 and 10");
  }
  return options;
}

function githubToken() {
  if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN;
  try {
    return execFileSync("gh", ["auth", "token"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    throw new Error("Set GITHUB_TOKEN or authenticate with `gh auth login`");
  }
}

function apiHeaders(token) {
  return {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${token}`,
    "X-GitHub-Api-Version": API_VERSION,
    "User-Agent": "ethereum-report-tool-activity",
  };
}

const wait = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

async function githubRequest(url, token, options = {}) {
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    const response = await fetch(url, { ...options, headers: { ...apiHeaders(token), ...options.headers } });
    if (response.ok) return response;
    const remaining = response.headers.get("x-ratelimit-remaining");
    if ((response.status === 403 || response.status === 429) && remaining === "0" && attempt < 4) {
      const reset = Number(response.headers.get("x-ratelimit-reset")) * 1_000;
      await wait(Math.max(1_000, reset - Date.now() + 1_000));
      continue;
    }
    throw new Error(`GitHub request failed: ${response.status} ${response.statusText} (${url})`);
  }
}

async function discoverCandidates(tool, query, token, pageLimit) {
  const repositories = new Map();
  let reportedMatches = 0;
  let incompleteResults = false;
  for (let page = 1; page <= pageLimit; page += 1) {
    const params = new URLSearchParams({ q: query, per_page: String(SEARCH_PAGE_SIZE), page: String(page) });
    const response = await githubRequest(`https://api.github.com/search/code?${params}`, token);
    const payload = await response.json();
    reportedMatches = payload.total_count;
    incompleteResults ||= payload.incomplete_results;
    for (const item of payload.items) {
      const fullName = item.repository.full_name;
      const existing = repositories.get(fullName.toLowerCase()) ?? {
        ...normalizeRepository(fullName),
        githubId: item.repository.id,
        url: item.repository.html_url,
        matches: [],
      };
      existing.matches.push({ path: item.path, blobSha: item.sha, htmlUrl: item.html_url });
      repositories.set(fullName.toLowerCase(), existing);
    }
    console.log(`  ${tool} search page ${page}: ${repositories.size} unique repositories`);
    if (payload.items.length < SEARCH_PAGE_SIZE || repositories.size >= SEARCH_RESULT_LIMIT) break;
    if (page < pageLimit) await wait(6_200);
  }
  return {
    candidates: [...repositories.values()],
    search: { query, reportedMatches, incompleteResults, retrievableResultLimit: SEARCH_RESULT_LIMIT },
  };
}

function graphqlString(value) {
  return JSON.stringify(value);
}

async function fetchMetadataBatch(repositories, token) {
  const fields = repositories.map((repository, index) => `
    r${index}: repository(owner: ${graphqlString(repository.owner)}, name: ${graphqlString(repository.name)}) {
      databaseId url isFork isArchived isDisabled isMirror isTemplate
      defaultBranchRef { name target { ... on Commit { oid committedDate url } } }
    }`).join("\n");
  const response = await githubRequest("https://api.github.com/graphql", token, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query: `query { ${fields} }` }),
  });
  const payload = await response.json();
  if (payload.errors?.length) throw new Error(`GraphQL error: ${payload.errors.map((error) => error.message).join("; ")}`);
  return repositories.map((repository, index) => ({ repository, metadata: payload.data[`r${index}`] }));
}

async function fetchAllMetadata(repositories, token) {
  const results = [];
  for (let index = 0; index < repositories.length; index += 50) {
    results.push(...await fetchMetadataBatch(repositories.slice(index, index + 50), token));
    console.log(`  metadata ${Math.min(index + 50, repositories.length)}/${repositories.length}`);
  }
  return results;
}

async function rawFile(repository, branch, filePath) {
  const encodedPath = filePath.split("/").map(encodeURIComponent).join("/");
  const url = `https://raw.githubusercontent.com/${encodeURIComponent(repository.owner)}/${encodeURIComponent(repository.name)}/${encodeURIComponent(branch)}/${encodedPath}`;
  const response = await fetch(url, { headers: { "User-Agent": "ethereum-report-tool-activity" } });
  return response.ok ? { url, text: await response.text() } : null;
}

async function verifySignature(tool, candidate, metadata) {
  const branch = metadata.defaultBranchRef?.name;
  if (!branch) return { verified: false, reason: "no_default_branch" };
  if (tool === "foundry") {
    for (const match of candidate.matches) {
      const file = await rawFile(candidate, branch, match.path);
      if (file) return { verified: true, evidence: { configPath: match.path, configUrl: file.url } };
    }
    return { verified: false, reason: "signature_missing_on_default_branch" };
  }

  for (const match of candidate.matches) {
    const config = await rawFile(candidate, branch, match.path);
    if (!config) continue;
    for (const packagePath of nearestPackageJsonPaths(match.path)) {
      const manifest = await rawFile(candidate, branch, packagePath);
      if (!manifest) continue;
      try {
        if (declaresHardhat(JSON.parse(manifest.text))) {
          return {
            verified: true,
            evidence: {
              configPath: match.path,
              configUrl: config.url,
              manifestPath: packagePath,
              manifestUrl: manifest.url,
            },
          };
        }
      } catch {
        // Invalid package JSON is not accepted as dependency evidence.
      }
    }
  }
  return { verified: false, reason: "hardhat_dependency_not_verified" };
}

async function mapConcurrent(items, concurrency, task) {
  const results = new Array(items.length);
  let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      results[index] = await task(items[index], index);
    }
  }));
  return results;
}

async function evaluateTool(tool, discovery, options, token, cutoff) {
  const sample = deterministicSample(discovery.candidates, options.sampleSize, options.seed);
  const withMetadata = await fetchAllMetadata(sample, token);
  let completed = 0;
  const repositories = await mapConcurrent(withMetadata, 12, async ({ repository, metadata }) => {
    const filteredBecause = exclusionReason(metadata);
    let verification = { verified: false, reason: filteredBecause };
    if (!filteredBecause) verification = await verifySignature(tool, repository, metadata);
    completed += 1;
    if (completed % 50 === 0 || completed === sample.length) console.log(`  verified ${completed}/${sample.length}`);
    const included = !filteredBecause && verification.verified;
    return {
      githubId: metadata?.databaseId ?? repository.githubId,
      fullName: repository.fullName,
      url: metadata?.url ?? repository.url,
      matchedSearchPaths: repository.matches,
      signatureEvidence: verification.evidence ?? null,
      defaultBranch: metadata?.defaultBranchRef?.name ?? null,
      latestDefaultBranchCommitAt: metadata?.defaultBranchRef?.target?.committedDate ?? null,
      latestDefaultBranchCommitUrl: metadata?.defaultBranchRef?.target?.url ?? null,
      included,
      active: included && new Date(metadata.defaultBranchRef.target.committedDate) >= cutoff,
      exclusionReason: included ? null : filteredBecause ?? verification.reason,
    };
  });
  const summary = activitySummary(repositories, cutoff);
  const exclusions = repositories.reduce((counts, repository) => {
    if (repository.exclusionReason) counts[repository.exclusionReason] = (counts[repository.exclusionReason] ?? 0) + 1;
    return counts;
  }, {});
  return {
    tool,
    search: discovery.search,
    uniqueRetrievableCandidates: discovery.candidates.length,
    sampledCandidates: sample.length,
    ...summary,
    excludedRepositories: sample.length - summary.verifiedRepositories,
    exclusionReasons: exclusions,
    repositories,
  };
}

function comparison(foundry, hardhat) {
  const foundryRate = foundry.activityRate;
  const hardhatRate = hardhat.activityRate;
  const foundryNames = new Set(foundry.repositories.filter((repo) => repo.included).map((repo) => repo.fullName.toLowerCase()));
  const shared = hardhat.repositories.filter((repo) => repo.included && foundryNames.has(repo.fullName.toLowerCase()));
  return {
    activityRateDifferencePercentagePoints:
      foundryRate === null || hardhatRate === null ? null : Number(((foundryRate - hardhatRate) * 100).toFixed(2)),
    foundryToHardhatActivityRatio:
      foundryRate === null || hardhatRate === null || hardhatRate === 0 ? null : Number((foundryRate / hardhatRate).toFixed(3)),
    sharedVerifiedRepositories: shared.length,
    sharedRepositoryNames: shared.map((repo) => repo.fullName),
  };
}

export async function runBenchmark(options) {
  const token = githubToken();
  const runAt = new Date();
  const cutoff = new Date(runAt.getTime() - options.windowDays * 86_400_000);
  await mkdir(options.output, { recursive: true });
  const results = {};
  for (const tool of ["foundry", "hardhat"]) {
    console.log(`\nDiscovering ${tool} candidates...`);
    const discovery = await discoverCandidates(tool, DEFAULT_QUERIES[tool], token, options.candidatePages);
    console.log(`Evaluating ${Math.min(discovery.candidates.length, options.sampleSize)} ${tool} candidates...`);
    results[tool] = await evaluateTool(tool, discovery, options, token, cutoff);
    await writeFile(path.join(options.output, `${tool}.json`), JSON.stringify(results[tool], null, 2) + "\n");
  }
  const output = {
    schemaVersion: 1,
    methodology: "verified-signature-sample",
    runAt: runAt.toISOString(),
    activityWindow: { days: options.windowDays, cutoff: cutoff.toISOString(), signal: "latest default-branch commit" },
    sampling: { seed: options.seed, targetPerTool: options.sampleSize, candidatePages: options.candidatePages },
    filters: ["fork", "archived", "disabled", "mirror", "template", "no default-branch commit"],
    limitations: [
      "GitHub code search exposes at most 1,000 ranked results per query.",
      "Confidence intervals quantify sampling uncertainty but not code-search ranking or indexing bias.",
      "Only public repositories indexed by GitHub code search can enter the sample.",
    ],
    tools: results,
    comparison: comparison(results.foundry, results.hardhat),
  };
  await writeFile(path.join(options.output, "benchmark.json"), JSON.stringify(output, null, 2) + "\n");
  return output;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  runBenchmark(parseArgs(process.argv.slice(2))).then((result) => {
    for (const tool of ["foundry", "hardhat"]) {
      const summary = result.tools[tool];
      console.log(`${tool}: ${summary.activeRepositories}/${summary.verifiedRepositories} active (${summary.activityRatePercent}%, 95% CI ${summary.confidence95.low}-${summary.confidence95.high}%)`);
    }
    console.log(`Results written to ${parseArgs(process.argv.slice(2)).output}`);
  }).catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
