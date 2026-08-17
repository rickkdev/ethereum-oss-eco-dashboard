#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const API_VERSION = "2022-11-28";
const ROOT = process.cwd();
const COHORT_PATH = path.join(ROOT, "data/ethereum-dapps-list.json");
const CATALOG_PATH = path.join(ROOT, "public/dev-tooling-list.csv");
const OUTPUT_PATH = path.join(ROOT, "public/prominent-dapps-market-share.json");
const CACHE_DIR = path.join(ROOT, "data/prominent-dapps-market-share/repositories");
const CONCURRENCY = Number(process.env.DAPP_SCAN_CONCURRENCY ?? 4);
const MAX_FILES_PER_REPO = Number(process.env.DAPP_SCAN_MAX_FILES ?? 250);
const REFRESH = process.env.DAPP_SCAN_REFRESH === "1";
const GENERIC_REPOSITORY_NAMES = new Set(["app", "account", "backend", "chains", "cli", "contracts", "core", "docs", "foundry", "frontend", "node", "protocol", "sdk", "smart-contracts", "solidity", "web"]);
const PRIMARY_SHARED_DOMAIN_TOOLS = new Set(["Alchemy", "Allium", "Dune", "Gelato", "Tenderly"]);

function githubToken() {
  if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN;
  try { return execFileSync("gh", ["auth", "token"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); }
  catch { return ""; }
}

function parseCsv(source) {
  const records = []; let row = []; let field = ""; let quoted = false;
  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (character === '"') {
      if (quoted && source[index + 1] === '"') { field += '"'; index += 1; } else quoted = !quoted;
    } else if (character === "," && !quoted) { row.push(field); field = ""; }
    else if ((character === "\n" || character === "\r") && !quoted) {
      if (character === "\r" && source[index + 1] === "\n") index += 1;
      row.push(field); if (row.some(Boolean)) records.push(row); row = []; field = "";
    } else field += character;
  }
  if (field || row.length) { row.push(field); records.push(row); }
  const [headers, ...rows] = records;
  return rows.map((values, rank) => Object.fromEntries(headers.map((header, index) => [header, values[index] ?? ""])));
}

function slug(value) { return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""); }
function usable(value) { return value && !["not-applicable", "nothing measured", "absent", "no repo to check"].includes(value.trim().toLowerCase()); }
function packageName(value) { return usable(value) ? value.trim().replace(/\s+\(\d+\s+of\s+\d+\s+packages\)$/i, "") : null; }
function npmPackageFromUrl(value) {
  if (!usable(value)) return null;
  try {
    const url = new URL(value);
    if (!/(^|\.)npmjs\.com$/i.test(url.hostname)) return null;
    const match = decodeURIComponent(url.pathname).match(/^\/package\/(.+?)\/?$/);
    return match?.[1] ?? null;
  } catch { return null; }
}
function basename(file) { return file.split("/").at(-1); }
function githubRepository(value) {
  const match = value?.match(/github\.com\/([^/\s]+)\/([^/#?\s]+)/i);
  return match ? `${match[1]}/${match[2].replace(/\.git$/, "")}`.toLowerCase() : null;
}
function websiteDomain(value) {
  if (!usable(value)) return null;
  try {
    const hostname = new URL(value).hostname.toLowerCase().replace(/^www\./, "");
    if (!hostname || hostname === "github.com" || hostname === "npmjs.com") return null;
    const labels = hostname.split(".");
    return labels.length > 2 ? labels.slice(-2).join(".") : hostname;
  } catch { return null; }
}
function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

const auth = githubToken();
const headers = { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": API_VERSION, "User-Agent": "ethereum-report-prominent-dapps" };
if (auth) headers.Authorization = `Bearer ${auth}`;
let rate = { limit: null, remaining: null, reset: null, resource: null };

async function request(url, options = {}) {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const response = await fetch(url, { ...options, headers: { ...headers, ...options.headers } });
    rate = {
      limit: Number(response.headers.get("x-ratelimit-limit")) || rate.limit,
      remaining: Number(response.headers.get("x-ratelimit-remaining")),
      reset: Number(response.headers.get("x-ratelimit-reset")) || rate.reset,
      resource: response.headers.get("x-ratelimit-resource") || rate.resource,
    };
    if (response.ok) return response;
    if (response.status === 403 || response.status === 429) {
      const retryAfter = Number(response.headers.get("retry-after")) * 1_000;
      const resetDelay = rate.remaining === 0 && rate.reset ? rate.reset * 1_000 - Date.now() + 1_500 : 0;
      await sleep(Math.max(1_000, retryAfter || resetDelay || (attempt + 1) * 10_000));
      continue;
    }
    throw new Error(`${response.status} ${response.statusText}: ${url}`);
  }
  throw new Error(`Retry limit reached: ${url}`);
}

function wantedFile(filePath) {
  const base = basename(filePath);
  return base === "package.json" || base === "Cargo.toml" || base === "pyproject.toml" || base === "Pipfile" || base === "go.mod"
    || base === "foundry.toml" || base === "remappings.txt" || base === ".gitmodules"
    || /^requirements.*\.txt$/i.test(base) || /^hardhat\.config\.(js|ts|cjs|mjs)$/i.test(base)
    || /^brownie-config\.ya?ml$/i.test(base) || /^ape-config\.ya?ml$/i.test(base)
    || (/^\.github\/workflows\//.test(filePath) && /\.ya?ml$/i.test(base));
}

function directPackages(filePath, text) {
  const base = basename(filePath); const packages = new Set(); let ecosystem = null;
  if (base === "package.json") {
    ecosystem = "npm";
    try {
      const document = JSON.parse(text);
      for (const field of ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies", "bundledDependencies"])
        for (const name of Object.keys(document[field] ?? {})) packages.add(name.toLowerCase());
    } catch {}
  } else if (base === "Cargo.toml") {
    ecosystem = "cargo";
    let section = "";
    for (const line of text.split(/\r?\n/)) {
      const header = line.match(/^\s*\[([^\]]+)\]/); if (header) { section = header[1].toLowerCase(); continue; }
      if (/dependencies/.test(section)) { const match = line.match(/^\s*([A-Za-z0-9_.-]+)\s*=/); if (match) packages.add(match[1].toLowerCase()); }
    }
  } else if (base === "go.mod") {
    ecosystem = "golang";
    for (const match of text.matchAll(/^\s*(github\.com\/[^\s]+)\s+v/img)) packages.add(match[1].toLowerCase());
  } else if (base === "pyproject.toml" || base === "Pipfile" || /^requirements.*\.txt$/i.test(base)) {
    ecosystem = "pypi";
    for (const line of text.split(/\r?\n/)) {
      const match = line.trim().match(/^([A-Za-z0-9_.-]+)(?:\[[^\]]+\])?\s*(?:[<>=!~@]|$)/);
      if (match && !match[1].startsWith("#")) packages.add(match[1].toLowerCase());
    }
  }
  return [...packages].map((name) => `${ecosystem}:${name}`);
}

function purlNames(sbom) {
  const packages = new Set();
  for (const item of sbom?.sbom?.packages ?? []) for (const ref of item.externalRefs ?? []) {
    if (ref.referenceType !== "purl") continue;
    const match = ref.referenceLocator.match(/^pkg:[^/]+\/(?:%40)?([^@?#]+)/i);
    if (match) packages.add(decodeURIComponent(match[1]).toLowerCase());
  }
  return packages;
}

async function scanRepository(repository, protocols) {
  const [owner, name] = repository.name.split("/");
  const cachePath = path.join(CACHE_DIR, `${owner}__${name}.json`);
  if (!REFRESH) {
    try {
      const cached = JSON.parse(await readFile(cachePath, "utf8"));
      if (cached.evidenceFiles?.every((file) => typeof file.text === "string") && Array.isArray(cached.vendorPaths)) return { ...cached, protocols };
    } catch {}
  }
  const apiRoot = `https://api.github.com/repos/${owner}/${name}`;
  const result = { repository: repository.name, url: repository.url, role: repository.role, protocols, scannedAt: new Date().toISOString(), directPackages: [], sbomPackages: [], evidenceFiles: [], errors: [] };
  try {
    const treeResponse = await request(`${apiRoot}/git/trees/${encodeURIComponent(repository.default_branch)}?recursive=1`);
    const tree = await treeResponse.json();
    result.commitSha = tree.sha; result.treeTruncated = Boolean(tree.truncated);
    result.vendorPaths = (tree.tree ?? []).map((item) => item.path).filter((item) => /(^|\/)(lib|libs|vendor|vendors|modules|dependencies)\//i.test(item)).slice(0, 10_000);
    const files = (tree.tree ?? []).filter((item) => item.type === "blob" && wantedFile(item.path)).slice(0, MAX_FILES_PER_REPO);
    result.matchedFileCount = files.length; result.fileLimitReached = files.length >= MAX_FILES_PER_REPO;
    const collected = await mapConcurrent(files, 10, async (file) => {
      const rawPath = file.path.split("/").map(encodeURIComponent).join("/");
      const response = await fetch(`https://raw.githubusercontent.com/${owner}/${name}/${encodeURIComponent(repository.default_branch)}/${rawPath}`);
      return response.ok ? { path: file.path, text: await response.text() } : null;
    });
    const packageSet = new Set();
    for (const file of collected.filter(Boolean)) {
      for (const dependency of directPackages(file.path, file.text)) packageSet.add(dependency);
      result.evidenceFiles.push({ path: file.path, foundry: basename(file.path) === "foundry.toml", hardhat: /^hardhat\.config\./i.test(basename(file.path)), text: file.text.slice(0, 300_000) });
    }
    result.directPackages = [...packageSet].sort();
  } catch (error) { result.errors.push(`tree: ${error.message}`); }
  try {
    const sbom = await (await request(`${apiRoot}/dependency-graph/sbom`)).json();
    result.sbomPackages = [...purlNames(sbom)].sort();
  } catch (error) { result.errors.push(`sbom: ${error.message}`); }
  await writeFile(cachePath, `${JSON.stringify(result, null, 2)}\n`);
  return result;
}

async function mapConcurrent(items, limit, callback) {
  const output = new Array(items.length); let cursor = 0; let completed = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++; output[index] = await callback(items[index], index); completed += 1;
      if (completed % 10 === 0 || completed === items.length) console.log(`scanned ${completed}/${items.length} repositories`);
    }
  }));
  return output;
}

await mkdir(CACHE_DIR, { recursive: true });
const cohort = JSON.parse(await readFile(COHORT_PATH, "utf8"));
const catalog = parseCsv((await readFile(CATALOG_PATH, "utf8")).replace(/^\uFEFF/, ""));
const catalogDomainCounts = new Map();
for (const row of catalog) {
  const domain = websiteDomain(row.moved_to) || websiteDomain(row.suggested_link) || websiteDomain(row["GitHub URL"]);
  if (domain) catalogDomainCounts.set(domain, (catalogDomainCounts.get(domain) ?? 0) + 1);
}
const repoMap = new Map();
for (const dapp of cohort.dapps) for (const repository of dapp.repositories) {
  const current = repoMap.get(repository.name) ?? { ...repository, protocols: [] };
  current.protocols.push(dapp.name); repoMap.set(repository.name, current);
}
const repositories = await mapConcurrent([...repoMap.values()], CONCURRENCY, (repo) => scanRepository(repo, [...new Set(repo.protocols)]));

const toolRows = catalog.map((row, index) => {
  const inferredNpmPackage = npmPackageFromUrl(row.moved_to) || npmPackageFromUrl(row.suggested_link) || npmPackageFromUrl(row["GitHub URL"]);
  const measuredPackage = packageName(row.package_measured) || inferredNpmPackage;
  const normalizedPackage = measuredPackage?.toLowerCase();
  const registry = row.package_registry?.trim().toLowerCase();
  const ecosystem = registry === "npm" || inferredNpmPackage ? "npm" : registry === "pypi" ? "pypi" : registry === "crates.io" ? "cargo" : null;
  const repositoryEvidence = [];
  const canonicalRepository = githubRepository(row.moved_to) || githubRepository(row.suggested_link) || githubRepository(row.numbers_from_repo) || githubRepository(row["GitHub URL"]);
  const domainCandidate = websiteDomain(row.moved_to) || websiteDomain(row.suggested_link) || websiteDomain(row["GitHub URL"]);
  const canonicalDomain = domainCandidate && (catalogDomainCounts.get(domainCandidate) === 1 || PRIMARY_SHARED_DOMAIN_TOOLS.has(row.Tool.trim())) ? domainCandidate : null;
  const isFoundry = /^Foundry \(forge\/cast\/anvil\)$/i.test(row.Tool);
  const isHardhat = row.Tool.trim().toLowerCase() === "hardhat";
  for (const repository of repositories) {
    const evidence = [];
    const directPackageMatch = normalizedPackage && (ecosystem
      ? repository.directPackages.includes(`${ecosystem}:${normalizedPackage}`)
      : repository.directPackages.some((dependency) => dependency.endsWith(`:${normalizedPackage}`)));
    if (directPackageMatch) evidence.push({ kind: "direct-package", ecosystem, value: measuredPackage });
    if (isFoundry) {
      for (const file of repository.evidenceFiles.filter((item) => item.foundry)) evidence.push({ kind: "config-file", path: file.path });
      for (const file of repository.evidenceFiles.filter((item) => item.text && /foundry-rs\/foundry-toolchain|\bforge\s+(build|test|script|install)\b/i.test(item.text))) evidence.push({ kind: "workflow", path: file.path });
    }
    if (isHardhat) for (const file of repository.evidenceFiles.filter((item) => item.hardhat)) evidence.push({ kind: "config-file", path: file.path });
    if (canonicalRepository && !usable(row.shared_repo_with)) {
      const escaped = canonicalRepository.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const referencePattern = new RegExp(`(?:github\\.com[/:]|uses:\\s*)${escaped}(?:\\.git)?(?:[@/#\\s'\"]|$)`, "i");
      for (const file of repository.evidenceFiles) if (referencePattern.test(file.text ?? "")) evidence.push({ kind: "repository-reference", path: file.path, value: canonicalRepository });
      const repoName = canonicalRepository.split("/").at(-1);
      if (repoName.length >= 6 && !GENERIC_REPOSITORY_NAMES.has(repoName)) for (const vendorPath of repository.vendorPaths ?? []) if (new RegExp(`(^|/)${repoName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(/|$)`, "i").test(vendorPath)) { evidence.push({ kind: "vendored-path", path: vendorPath, value: canonicalRepository }); break; }
    }
    if (canonicalDomain) {
      const escapedDomain = canonicalDomain.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const domainPattern = new RegExp(`(?:^|[^a-z0-9.-])(?:[a-z0-9-]+\\.)*${escapedDomain}(?:[/:?#'\"\\s]|$)`, "i");
      for (const file of repository.evidenceFiles) if (domainPattern.test(file.text ?? "")) evidence.push({ kind: "service-domain-reference", path: file.path, value: canonicalDomain });
    }
    if (evidence.length) repositoryEvidence.push({ repository: repository.repository, role: repository.role, protocols: repository.protocols, evidence });
  }
  const protocols = [...new Set(repositoryEvidence.flatMap((item) => item.protocols))].sort();
  const transitiveOnlyRepositories = normalizedPackage ? repositories.filter((repo) => repo.sbomPackages.includes(normalizedPackage) && !repo.directPackages.some((dependency) => dependency.endsWith(`:${normalizedPackage}`))).map((repo) => repo.repository) : [];
  const hasPackageDetector = Boolean(normalizedPackage && ecosystem);
  const detector = hasPackageDetector
    ? "direct-package"
    : isFoundry || isHardhat
      ? "exact-config"
      : canonicalRepository
        ? "canonical-repository-reference"
        : canonicalDomain
          ? "service-domain-reference"
        : null;
  const measurementStatus = protocols.length ? "observed" : detector ? "not_observed" : "not_measured";
  return {
    rank: index + 1, toolId: `${slug(row.Tool)}-${index + 1}`, tool: row.Tool, category: row.Category || row.category || "Uncategorized",
    primaryType: row["Primary Type"] || null, githubUrl: row["GitHub URL"] || null, packageRegistry: row.package_registry || null,
    packageMeasured: measuredPackage, builderRelevant: row.builder_relevant || null, maintenanceStatus: row.maintenance_status || null,
    detector, measurementStatus, protocolsUsing: protocols.length, protocolDenominator: cohort.count, protocolSharePct: measurementStatus === "not_measured" ? null : Number((protocols.length / cohort.count * 100).toFixed(2)),
    repositoriesUsing: repositoryEvidence.length, repositoryDenominator: repositories.length, repositorySharePct: Number((repositoryEvidence.length / repositories.length * 100).toFixed(2)),
    protocols, repositoryEvidence, transitiveOnlyRepositories,
  };
}).sort((a, b) => b.protocolsUsing - a.protocolsUsing || b.repositoriesUsing - a.repositoriesUsing || a.tool.localeCompare(b.tool));

const foundry = toolRows.find((row) => /^Foundry \(forge\/cast\/anvil\)$/i.test(row.tool));
const hardhat = toolRows.find((row) => row.tool.trim().toLowerCase() === "hardhat");
const foundrySet = new Set(foundry?.protocols ?? []); const hardhatSet = new Set(hardhat?.protocols ?? []);
const allProtocols = cohort.dapps.map((dapp) => dapp.name);
const comparison = {
  foundryOnly: allProtocols.filter((name) => foundrySet.has(name) && !hardhatSet.has(name)),
  hardhatOnly: allProtocols.filter((name) => hardhatSet.has(name) && !foundrySet.has(name)),
  both: allProtocols.filter((name) => foundrySet.has(name) && hardhatSet.has(name)),
  neitherDetected: allProtocols.filter((name) => !foundrySet.has(name) && !hardhatSet.has(name)),
};
const failed = repositories.filter((repo) => repo.errors.some((error) => error.startsWith("tree:")));
const output = {
  schemaVersion: 1, title: "Prominent Dapps Market Share", generatedAt: new Date().toISOString(),
  methodology: "Direct declared dependencies, canonical repository references, exact tool configuration, and unambiguous service-domain references across the canonical repositories of the curated prominent Ethereum dapp cohort. SBOM packages are retained as secondary/transitive evidence and do not count toward headline adoption.",
  limitations: ["Open-source repositories only; private production code is not observable.", "Protocol share counts a protocol once even when several of its repositories use a tool.", "No detection means not observed, not proof of absence.", "The catalog contains bundled, hosted, deprecated, and non-package tools for which repository adoption may be not applicable."],
  cohort: { protocols: cohort.count, repositories: repositories.length, successfullyScannedRepositories: repositories.length - failed.length, failedRepositories: failed.map((repo) => repo.repository) },
  catalog: { tools: toolRows.length, toolsWithObservedUsage: toolRows.filter((row) => row.measurementStatus === "observed").length, toolsNotObserved: toolRows.filter((row) => row.measurementStatus === "not_observed").length, toolsNotMeasured: toolRows.filter((row) => row.measurementStatus === "not_measured").length },
  rateLimitAtEnd: rate, foundryHardhatComparison: comparison, tools: toolRows,
};
await writeFile(OUTPUT_PATH, `${JSON.stringify(output, null, 2)}\n`);
console.log(`wrote ${toolRows.length} tools to ${OUTPUT_PATH}`);
