#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";

import { activitySummary, declaresGitDependency, exclusionReason, measurementStatus } from "./tool-activity-lib.mjs";

const OUTPUT = "public/tool-activity-all.json";
const CHECKPOINT = "data/tool-activity/git-dependency-recovery.json";
const API_VERSION = "2022-11-28";
const PAGE_SIZE = 100;
const PAGE_LIMIT = Number(process.env.RECOVERY_PAGE_LIMIT ?? 1);
if (!Number.isInteger(PAGE_LIMIT) || PAGE_LIMIT < 1 || PAGE_LIMIT > 10) throw new Error("RECOVERY_PAGE_LIMIT must be between 1 and 10");
const ALLOWED_BASENAMES = new Set(["package.json", "Cargo.toml", "pyproject.toml", "requirements.txt", "Pipfile", "go.mod", "foundry.toml", ".gitmodules"]);

function token() {
  if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN;
  return execFileSync("gh", ["auth", "token"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
}

const wait = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));
const headers = (auth) => ({ Accept: "application/vnd.github+json", Authorization: `Bearer ${auth}`, "X-GitHub-Api-Version": API_VERSION, "User-Agent": "ethereum-report-git-dependency-recovery" });

async function request(url, auth, options = {}) {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const response = await fetch(url, { ...options, headers: { ...headers(auth), ...options.headers } });
    if (response.ok) return response;
    if (response.status === 403 || response.status === 429) {
      const reset = Number(response.headers.get("x-ratelimit-reset")) * 1_000;
      const delay = response.headers.get("x-ratelimit-remaining") === "0" && reset > Date.now() ? reset - Date.now() + 1_500 : 10_000 * (attempt + 1);
      await wait(Math.max(1_000, delay));
      continue;
    }
    throw new Error(`${response.status} ${response.statusText}`);
  }
  throw new Error("GitHub request retry limit reached");
}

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

function officialRepository(row) {
  return /^[^/\s]+\/[^/\s]+$/.test(row.numbers_from_repo) ? row.numbers_from_repo : null;
}

async function search(repositoryName, auth) {
  const repositories = new Map();
  let reportedCount = 0; let incomplete = false; let pagesRetrieved = 0; let exhausted = false;
  for (let page = 1; page <= PAGE_LIMIT; page += 1) {
    const params = new URLSearchParams({ q: `"github.com/${repositoryName}"`, per_page: String(PAGE_SIZE), page: String(page) });
    const response = await request(`https://api.github.com/search/code?${params}`, auth);
    const payload = await response.json();
    reportedCount = payload.total_count; incomplete ||= payload.incomplete_results; pagesRetrieved = page;
    for (const item of payload.items) {
      const basename = item.path.split("/").at(-1);
      if (!ALLOWED_BASENAMES.has(basename)) continue;
      const key = item.repository.full_name.toLowerCase();
      const candidate = repositories.get(key) ?? { fullName: item.repository.full_name, owner: item.repository.owner.login, name: item.repository.name, url: item.repository.html_url, matches: [] };
      candidate.matches.push({ path: item.path, htmlUrl: item.html_url });
      repositories.set(key, candidate);
    }
    if (payload.items.length < PAGE_SIZE) { exhausted = true; break; }
    if (page < PAGE_LIMIT) await wait(6_200);
  }
  return { repositories: [...repositories.values()], reportedCount, incomplete, pagesRetrieved, exhausted };
}

async function metadata(candidates, auth) {
  const results = [];
  for (let start = 0; start < candidates.length; start += 50) {
    const batch = candidates.slice(start, start + 50);
    const fields = batch.map((repo, index) => `r${index}:repository(owner:${JSON.stringify(repo.owner)},name:${JSON.stringify(repo.name)}){url isFork isArchived isDisabled isMirror isTemplate defaultBranchRef{name target{... on Commit{committedDate url}}}}`).join("\n");
    const response = await request("https://api.github.com/graphql", auth, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ query: `query{${fields}}` }) });
    const payload = await response.json();
    if (payload.errors) throw new Error(payload.errors.map((error) => error.message).join("; "));
    results.push(...batch.map((candidate, index) => ({ candidate, metadata: payload.data[`r${index}`] })));
  }
  return results;
}

async function raw(candidate, branch, filePath) {
  const encoded = filePath.split("/").map(encodeURIComponent).join("/");
  const url = `https://raw.githubusercontent.com/${candidate.owner}/${candidate.name}/${encodeURIComponent(branch)}/${encoded}`;
  const response = await fetch(url, { headers: { "User-Agent": "ethereum-report-git-dependency-recovery" } });
  return response.ok ? { url, text: await response.text() } : null;
}

async function verify(candidate, meta, repositoryName) {
  for (const match of candidate.matches) {
    const file = await raw(candidate, meta.defaultBranchRef.name, match.path);
    if (file && declaresGitDependency(match.path, file.text, repositoryName)) return { ok: true, evidence: file.url };
  }
  return { ok: false };
}

async function recover(tool, row, cutoff, auth) {
  const repositoryName = officialRepository(row);
  const discovery = await search(repositoryName, auth);
  const pairs = await metadata(discovery.repositories, auth);
  const owner = repositoryName.split("/")[0].toLowerCase();
  const repositories = [];
  for (const { candidate, metadata: meta } of pairs) {
    const excluded = candidate.owner.toLowerCase() === owner ? "vendor_owned" : exclusionReason(meta);
    if (excluded) { repositories.push({ fullName: candidate.fullName, url: candidate.url, included: false, exclusionReason: excluded }); continue; }
    const check = await verify(candidate, meta, repositoryName);
    const commitAt = meta.defaultBranchRef.target.committedDate;
    repositories.push({ fullName: candidate.fullName, url: candidate.url, included: check.ok, active: check.ok && new Date(commitAt) >= cutoff, latestDefaultBranchCommitAt: commitAt, latestDefaultBranchCommitUrl: meta.defaultBranchRef.target.url, evidence: check.evidence ?? null, evidenceClass: "git_dependency", signatureId: `git-${repositoryName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`, exclusionReason: check.ok ? null : "signature_not_verified" });
  }
  const summary = activitySummary(repositories, cutoff);
  const source = { id: "github_code_search_git_dependency", method: `Exact git dependency on github.com/${repositoryName}`, reportedCount: discovery.reportedCount, retrievedCount: discovery.repositories.length, verifiedRepositoryCount: summary.verifiedRepositories, activeRepositoryCount: summary.activeRepositories, activityRatePercent: summary.activityRatePercent, confidence95: summary.confidence95, complete: !discovery.incomplete && discovery.exhausted };
  const nextStatus = summary.verifiedRepositories ? measurementStatus({ hasSignature: true, verifiedRepositoryCount: summary.verifiedRepositories, sources: [source] }) : "not_applicable";
  return { ...tool, status: summary.verifiedRepositories ? "complete" : tool.status, measurementStatus: nextStatus, applicabilityReason: summary.verifiedRepositories ? null : tool.applicabilityReason, method: summary.verifiedRepositories ? source.method : tool.method, evidenceClasses: summary.verifiedRepositories ? ["git_dependency"] : tool.evidenceClasses, retrievedCandidates: discovery.repositories.length, analyzedRepositories: summary.verifiedRepositories, activeRepositories: summary.activeRepositories, excludedRepositories: discovery.repositories.length - summary.verifiedRepositories, activityRatePercent: summary.activityRatePercent, confidence95: summary.confidence95, verifiedRepositoryCount: summary.verifiedRepositories, activeRepositoryCount: summary.activeRepositories, observedRatePercent: summary.activityRatePercent, publishableRatePercent: nextStatus === "publishable" ? summary.activityRatePercent : null, sources: summary.verifiedRepositories ? [source] : [], sourceConflict: false, repositories };
}

const auth = token();
const catalog = parseCsv(await readFile("public/dev-tooling-list.csv", "utf8"));
const document = JSON.parse(await readFile(OUTPUT, "utf8"));
let checkpoint = { schemaVersion: 1, startedAt: new Date().toISOString(), completedRanks: [], results: [] };
try { checkpoint = JSON.parse(await readFile(CHECKPOINT, "utf8")); } catch {}
const completed = new Set(checkpoint.completedRanks);
const targets = document.tools.filter((tool) => tool.measurementStatus === "not_applicable" && officialRepository(catalog[tool.rank - 1]));

const pending = targets.filter((target) => !completed.has(target.rank));
for (let start = 0; start < pending.length; start += 4) {
  const batch = pending.slice(start, start + 4);
  const outcomes = await Promise.all(batch.map(async (target, offset) => {
    console.log(`[${completed.size + offset + 1}/${targets.length}] ${target.tool}`);
    try { return { target, result: await recover(target, catalog[target.rank - 1], new Date(document.cutoff), auth) }; }
    catch (error) { return { target, error: error instanceof Error ? error.message : String(error) }; }
  }));
  for (const { target, result, error } of outcomes) {
    if (result) {
      document.tools[target.rank - 1] = result;
      checkpoint.results.push({ rank: result.rank, tool: result.tool, status: result.measurementStatus, verifiedRepositoryCount: result.verifiedRepositoryCount, activeRepositoryCount: result.activeRepositoryCount, observedRatePercent: result.observedRatePercent });
    } else checkpoint.results.push({ rank: target.rank, tool: target.tool, status: "collection_error", error });
    completed.add(target.rank);
  }
  checkpoint.completedRanks = [...completed]; checkpoint.updatedAt = new Date().toISOString();
  await writeFile(OUTPUT, `${JSON.stringify(document, null, 2)}\n`);
  await writeFile(CHECKPOINT, `${JSON.stringify(checkpoint, null, 2)}\n`);
}
checkpoint.completedAt = new Date().toISOString();
await writeFile(CHECKPOINT, `${JSON.stringify(checkpoint, null, 2)}\n`);
console.log(`Recovery complete: ${targets.length} tools checked.`);
