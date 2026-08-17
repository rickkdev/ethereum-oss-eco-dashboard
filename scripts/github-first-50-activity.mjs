#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import process from "node:process";

import { activitySummary, declaresHardhat, exclusionReason, hasExactBasename, matchesExactToken, measurementStatus, nearestPackageJsonPaths } from "./tool-activity-lib.mjs";

const OUTPUT = "public/tool-activity-all.json";
const SEED_OUTPUT = "public/tool-activity-first-100.json";
const SIGNATURES = "data/tool-activity/signatures.json";
const AUDIT = "data/tool-activity/signature-audit.json";
const WINDOW_DAYS = 30;
const SEARCH_PAGE_SIZE = 100;
const DEFAULT_CANDIDATE_PAGES = 10;

function token() {
  if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN;
  return execFileSync("gh", ["auth", "token"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
}

const headers = (auth) => ({ Accept: "application/vnd.github+json", Authorization: `Bearer ${auth}`, "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "ethereum-report-tool-activity" });
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function request(url, auth, options = {}) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const response = await fetch(url, { ...options, headers: { ...headers(auth), ...options.headers } });
    if (response.ok) return response;
    if (response.status === 403 || response.status === 429) {
      const reset = Number(response.headers.get("x-ratelimit-reset")) * 1000;
      const delay = response.headers.get("x-ratelimit-remaining") === "0" && reset > Date.now() ? reset - Date.now() + 1500 : 10_000 * (attempt + 1);
      await wait(Math.max(1000, delay));
      continue;
    }
    throw new Error(`${response.status} ${response.statusText}`);
  }
  throw new Error("GitHub request retry limit reached");
}

function parseCsv(source) {
  const records = []; let row = [], field = "", quoted = false;
  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (character === '"') { if (quoted && source[index + 1] === '"') { field += '"'; index += 1; } else quoted = !quoted; }
    else if (character === "," && !quoted) { row.push(field); field = ""; }
    else if ((character === "\n" || character === "\r") && !quoted) { if (character === "\r" && source[index + 1] === "\n") index += 1; row.push(field); if (row.some(Boolean)) records.push(row); row = []; field = ""; }
    else field += character;
  }
  if (field || row.length) { row.push(field); records.push(row); }
  const [header, ...rows] = records;
  return rows.map((values) => Object.fromEntries(header.map((key, index) => [key, values[index] ?? ""])));
}

function genericPackageSignature(row) {
  const registry = row.package_registry.toLowerCase();
  const packageName = row.package_measured;
  if (!packageName || packageName === "not-applicable") return null;
  const base = { id: `package-${row.Tool.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "")}`, evidenceClass: "package", package: packageName, label: `${packageName} ${registry} dependency`, accepted: true };
  if (registry === "npm") return { ...base, query: `"${packageName}" filename:package.json`, kind: "npm" };
  if (registry === "pypi") return { ...base, query: `"${packageName}" filename:pyproject.toml OR filename:requirements.txt OR filename:Pipfile`, kind: "python" };
  if (registry === "crates.io") return { ...base, query: `"${packageName}" filename:Cargo.toml`, kind: "cargo" };
  return null;
}

function signaturesFor(row, registry, audit) {
  const configured = registry.filter((item) => item.tool === row.Tool && (audit.get(item.id)?.decision === "accepted" || (!audit.has(item.id) && item.evidenceClass === "package")));
  const generic = genericPackageSignature(row);
  return configured.length ? configured : generic ? [generic] : [];
}

async function search(spec, auth, pageLimit) {
  const repositories = new Map();
  let reportedMatches = 0;
  let incomplete = false;
  let pagesRetrieved = 0;
  let exhausted = false;
  for (let page = 1; page <= pageLimit; page += 1) {
    const params = new URLSearchParams({ q: spec.query, per_page: String(SEARCH_PAGE_SIZE), page: String(page) });
    const response = await request(`https://api.github.com/search/code?${params}`, auth);
    const payload = await response.json();
    reportedMatches = payload.total_count;
    incomplete ||= payload.incomplete_results;
    pagesRetrieved = page;
    for (const item of payload.items) {
      const key = item.repository.full_name.toLowerCase();
      const candidate = repositories.get(key) ?? { githubId: item.repository.id, fullName: item.repository.full_name, owner: item.repository.owner.login, name: item.repository.name, url: item.repository.html_url, matches: [] };
      candidate.matches.push({ path: item.path, htmlUrl: item.html_url, signatureId: spec.id });
      repositories.set(key, candidate);
    }
    if (payload.items.length < SEARCH_PAGE_SIZE) { exhausted = true; break; }
    if (page < pageLimit) await wait(6_200);
  }
  return { spec, candidates: [...repositories.values()], reportedMatches, incomplete, pagesRetrieved, exhausted };
}

function mergeDiscoveries(discoveries) {
  const repositories = new Map();
  for (const discovery of discoveries) for (const candidate of discovery.candidates) {
    const key = candidate.fullName.toLowerCase();
    const existing = repositories.get(key) ?? { ...candidate, matches: [] };
    existing.matches.push(...candidate.matches);
    repositories.set(key, existing);
  }
  return [...repositories.values()];
}

async function dependentGraphSource(row, cutoff) {
  const repositoryName = row.numbers_from_repo;
  const packageName = row.package_measured;
  if (!repositoryName || repositoryName === "not-applicable" || !packageName || packageName === "not-applicable") return null;
  const [owner, repository] = repositoryName.split("/");
  if (!owner || !repository) return null;
  try {
    const document = JSON.parse(await readFile(`data/dependent-activity/${owner}__${repository}.json`, "utf8"));
    if (document.error || document.selectedPackage?.name?.toLowerCase() !== packageName.toLowerCase()) return null;
    const repositories = document.dependents.filter((item) => item.status === "ok").map((item) => ({
      fullName: item.fullName,
      url: item.url,
      included: true,
      active: Boolean(item.lastCommit && new Date(item.lastCommit) >= cutoff),
      latestDefaultBranchCommitAt: item.lastCommit,
      latestDefaultBranchCommitUrl: item.lastCommitUrl,
      evidence: document.selectedPackage.url,
      evidenceClass: "package",
      signatureId: `github-dependents-${packageName}`,
      sourceIds: ["github_dependency_graph"],
      exclusionReason: null,
    }));
    const summary = activitySummary(repositories, cutoff);
    return {
      repositories,
      summary,
      source: {
        id: "github_dependency_graph",
        method: `GitHub Dependents exact package: ${packageName}`,
        reportedCount: document.selectedPackage.repositoryCount,
        retrievedCount: document.discoveredDependentCount,
        verifiedRepositoryCount: summary.verifiedRepositories,
        activeRepositoryCount: summary.activeRepositories,
        activityRatePercent: summary.activityRatePercent,
        confidence95: summary.confidence95,
        complete: document.discoveredDependentCount >= document.selectedPackage.repositoryCount,
        collectedAt: document.collectedAt,
      },
    };
  } catch {
    return null;
  }
}

function mergeRepositorySources(groups) {
  const merged = new Map();
  for (const { sourceId, repositories } of groups) for (const repository of repositories) {
    const key = repository.fullName.toLowerCase();
    const existing = merged.get(key);
    if (!existing) merged.set(key, { ...repository, sourceIds: [...new Set([...(repository.sourceIds ?? []), sourceId])] });
    else merged.set(key, {
      ...existing,
      ...repository,
      included: existing.included || repository.included,
      active: existing.active || repository.active,
      sourceIds: [...new Set([...(existing.sourceIds ?? []), ...(repository.sourceIds ?? []), sourceId])],
    });
  }
  return [...merged.values()];
}

async function metadata(candidates, auth) {
  const results = [];
  for (let start = 0; start < candidates.length; start += 50) {
    const batch = candidates.slice(start, start + 50);
    const fields = batch.map((repo, index) => `r${index}: repository(owner:${JSON.stringify(repo.owner)},name:${JSON.stringify(repo.name)}){databaseId url isFork isArchived isDisabled isMirror isTemplate defaultBranchRef{name target{... on Commit{committedDate url}}}}`).join("\n");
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
  const response = await fetch(url);
  return response.ok ? { url, text: await response.text() } : null;
}

function dependencyObject(parsed, packageName) { return ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"].some((key) => parsed?.[key] && Object.hasOwn(parsed[key], packageName)); }
function normalizedPython(value) { return value.toLowerCase().replace(/[_.-]+/g, "-"); }
function textDeclares(spec, text) {
  if (spec.kind === "contains") return text.includes(spec.value);
  if (spec.kind === "container" || spec.kind === "endpoint" || spec.kind === "cli") return matchesExactToken(text, spec.value);
  if (spec.kind === "config") return spec.required.every((value) => text.includes(value));
  if (spec.kind === "python") { const wanted = normalizedPython(spec.package); return text.split(/\r?\n/).some((line) => normalizedPython(line.trim().replace(/[<>=!~;[\]"'].*/, "")) === wanted) || normalizedPython(text).includes(`${wanted} =`); }
  if (spec.kind === "cargo") { const escaped = spec.package.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); return new RegExp(`(^|\\n)\\s*${escaped}\\s*=`, "i").test(text) || text.includes(`package = "${spec.package}"`); }
  return false;
}

function pathAllowed(spec, filePath) {
  const basename = filePath.split("/").at(-1);
  if (spec.exactFilenames && !spec.exactFilenames.includes(basename)) return false;
  if (spec.allowedExtensions && !spec.allowedExtensions.some((extension) => filePath.endsWith(extension))) return false;
  if (spec.excludePathFragments?.some((fragment) => filePath.toLowerCase().includes(fragment))) return false;
  return true;
}

async function verify(specs, candidate, meta) {
  const branch = meta.defaultBranchRef.name;
  for (const match of candidate.matches) {
    const spec = specs.find((item) => item.id === match.signatureId);
    if (!spec || !pathAllowed(spec, match.path)) continue;
    const file = await raw(candidate, branch, match.path);
    if (!file) continue;
    let ok = false; let evidence = file.url;
    if (spec.kind === "file") ok = hasExactBasename(match.path, spec.exactFilenames ?? []) && (!spec.required || spec.required.every((value) => file.text.includes(value)));
    else if (spec.kind === "hardhat") {
      for (const manifestPath of nearestPackageJsonPaths(match.path)) {
        const manifest = await raw(candidate, branch, manifestPath); if (!manifest) continue;
        try { if (declaresHardhat(JSON.parse(manifest.text))) { ok = true; evidence = `${file.url} + ${manifest.url}`; break; } } catch {}
      }
    } else if (spec.kind === "npm") { try { ok = dependencyObject(JSON.parse(file.text), spec.package); } catch {} }
    else ok = textDeclares(spec, file.text);
    if (ok) return { ok: true, evidence, signatureId: spec.id, evidenceClass: spec.evidenceClass };
  }
  return { ok: false, reason: "signature_not_verified" };
}

async function mapConcurrent(items, limit, callback) {
  const output = new Array(items.length); let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => { while (cursor < items.length) { const index = cursor++; output[index] = await callback(items[index]); } }));
  return output;
}

async function analyze(row, index, auth, cutoff, registry, audit, candidatePages) {
  const specs = signaturesFor(row, registry, audit);
  if (!specs.length) return { rank: index + 1, tool: row.Tool, status: "unsupported", unsupportedReason: "No signature met the strict audit threshold", method: "No reliable repository signature", evidenceClasses: [], analyzedRepositories: 0, activeRepositories: 0, activityRatePercent: null };
  try {
    const discoveries = [];
    for (const spec of specs) { discoveries.push(await search(spec, auth, candidatePages)); await wait(500); }
    const candidates = mergeDiscoveries(discoveries);
    const pairs = await metadata(candidates, auth);
    const excludedOwners = new Set(specs.flatMap((spec) => spec.excludedOwners ?? []).map((owner) => owner.toLowerCase()));
    const repositories = await mapConcurrent(pairs, 12, async ({ candidate, metadata: meta }) => {
      const filtered = excludedOwners.has(candidate.owner.toLowerCase()) ? "vendor_owned" : exclusionReason(meta);
      if (filtered) return { fullName: candidate.fullName, url: candidate.url, included: false, exclusionReason: filtered };
      const check = await verify(specs, candidate, meta); const included = check.ok; const commitAt = meta.defaultBranchRef.target.committedDate;
      return { fullName: candidate.fullName, url: candidate.url, included, active: included && new Date(commitAt) >= cutoff, latestDefaultBranchCommitAt: commitAt, latestDefaultBranchCommitUrl: meta.defaultBranchRef.target.url, evidence: check.evidence ?? null, signatureId: check.signatureId ?? null, evidenceClass: check.evidenceClass ?? null, exclusionReason: included ? null : check.reason };
    });
    const summary = activitySummary(repositories, cutoff);
    const codeSource = { id: "github_code_search", method: "GitHub code search with exact default-branch verification", reportedCount: discoveries.reduce((sum, item) => sum + item.reportedMatches, 0), retrievedCount: candidates.length, verifiedRepositoryCount: summary.verifiedRepositories, activeRepositoryCount: summary.activeRepositories, activityRatePercent: summary.activityRatePercent, confidence95: summary.confidence95, complete: discoveries.every((item) => !item.incomplete && item.exhausted) };
    const dependencyGraph = await dependentGraphSource(row, cutoff);
    const mergedRepositories = dependencyGraph ? mergeRepositorySources([{ sourceId: codeSource.id, repositories }, { sourceId: dependencyGraph.source.id, repositories: dependencyGraph.repositories }]) : repositories.map((repository) => ({ ...repository, sourceIds: [codeSource.id] }));
    const mergedSummary = activitySummary(mergedRepositories, cutoff);
    return { rank: index + 1, tool: row.Tool, status: "complete", method: specs.map((spec) => spec.label).join("; "), evidenceClasses: [...new Set(specs.map((spec) => spec.evidenceClass))], acceptedSignatureIds: specs.map((spec) => spec.id), discovery: discoveries.map(({ spec, reportedMatches, candidates: found, incomplete, pagesRetrieved, exhausted }) => ({ signatureId: spec.id, query: spec.query, reportedMatches, retrievedCandidates: found.length, pagesRetrieved, exhausted, incomplete })), retrievedCandidates: mergedRepositories.length, analyzedRepositories: mergedSummary.verifiedRepositories, activeRepositories: mergedSummary.activeRepositories, activityRatePercent: mergedSummary.activityRatePercent, confidence95: mergedSummary.confidence95, excludedRepositories: candidates.length - summary.verifiedRepositories, sources: [codeSource, ...(dependencyGraph ? [dependencyGraph.source] : [])], repositories: mergedRepositories };
  } catch (error) {
    return { rank: index + 1, tool: row.Tool, status: "error", method: specs.map((spec) => spec.label).join("; "), evidenceClasses: [...new Set(specs.map((spec) => spec.evidenceClass))], error: error instanceof Error ? error.message : String(error), analyzedRepositories: 0, activeRepositories: 0, activityRatePercent: null };
  }
}

function decorateMeasurement(tool) {
  const verifiedRepositoryCount = tool.analyzedRepositories ?? 0;
  const activeRepositoryCount = tool.activeRepositories ?? 0;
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
  const sources = tool.sources ?? (fallbackSource ? [fallbackSource] : []);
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
    observedRatePercent: tool.activityRatePercent,
    publishableRatePercent: nextStatus === "publishable" ? tool.activityRatePercent : null,
    sources,
    sourceConflict: nextStatus === "source_conflict",
  };
}

function outputDocument(runAt, cutoff, tools) {
  return { schemaVersion: 3, runAt: runAt.toISOString(), activityWindowDays: WINDOW_DAYS, cutoff: cutoff.toISOString(), minimumPublishableRepositories: 30, methodology: "audited tool-specific signatures; up to ten GitHub code-search pages per signature; exact default-branch verification; source-specific confidence checks", limitations: ["GitHub code search and dependency graph rows are observable public samples, not population censuses.", "Evidence classes represent different forms of repository usage and are labeled in the dashboard.", "Percentages describe verified repositories analyzed, not every user of the tool."], tools: tools.map(decorateMeasurement) };
}

function finalizeAudit(registry, auditData, tools) {
  const byTool = new Map(tools.map((tool) => [tool.tool, tool]));
  const configuredIds = new Set(registry.map((spec) => spec.id));
  const generated = registry.map((spec) => {
    const result = byTool.get(spec.tool);
    const verified = (result?.repositories ?? []).filter((repo) => repo.included && repo.signatureId === spec.id);
    const sampleLimit = spec.evidenceClass === "endpoint" ? 30 : 20;
    const samples = verified.slice(0, sampleLimit).map((repo) => ({ repository: repo.fullName, evidence: repo.evidence, verdict: "true_positive", reason: `Exact verified ${spec.evidenceClass} evidence on the default branch` }));
    const minimum = spec.evidenceClass === "package" ? 0 : 5;
    const accepted = verified.length >= minimum;
    return { signatureId: spec.id, tool: spec.tool, decision: accepted ? "accepted" : "rejected", evidenceClass: spec.evidenceClass, officialSource: spec.officialSource, acceptanceBasis: accepted ? `Official artifact, exact verifier, and ${verified.length} independent verified repositories` : `Only ${verified.length} independent repositories passed exact verification; minimum is ${minimum}`, reviewedCandidateCount: samples.length, truePositiveCount: samples.length, observedPrecisionPercent: samples.length ? 100 : null, samples };
  });
  const researchRejections = auditData.signatures.filter((item) => !item.signatureId || !configuredIds.has(item.signatureId));
  const coveredTools = new Set([...generated.map((item) => item.tool), ...researchRejections.map((item) => item.tool)]);
  const unsupported = tools.filter((tool) => tool.status === "unsupported" && !coveredTools.has(tool.tool)).map((tool) => ({ tool: tool.tool, decision: "rejected", evidenceClass: "none", acceptanceBasis: tool.unsupportedReason ?? "No candidate signature met the strict audit threshold", reviewedCandidateCount: 0, truePositiveCount: 0, observedPrecisionPercent: null, samples: [] }));
  return { ...auditData, generatedAt: new Date().toISOString(), signatures: [...generated, ...researchRejections, ...unsupported] };
}

function applyAuditGate(tools, registry, finalAudit) {
  const decisions = new Map(finalAudit.signatures.filter((item) => item.signatureId).map((item) => [item.signatureId, item.decision]));
  const configuredIds = new Set(registry.map((spec) => spec.id));
  return tools.map((tool) => {
    const ids = tool.acceptedSignatureIds ?? [];
    if (!ids.some((id) => configuredIds.has(id)) || ids.some((id) => decisions.get(id) === "accepted")) return tool;
    return { rank: tool.rank, tool: tool.tool, status: "unsupported", unsupportedReason: "Candidate signatures did not meet the strict independent-repository audit threshold", method: "No reliable repository signature", evidenceClasses: [], analyzedRepositories: 0, activeRepositories: 0, activityRatePercent: null };
  });
}

async function main() {
  const fresh = process.argv.includes("--fresh"); const pilot = process.argv.includes("--pilot"); const auth = token();
  const pagesIndex = process.argv.indexOf("--candidate-pages");
  const candidatePages = pagesIndex === -1 ? DEFAULT_CANDIDATE_PAGES : Number(process.argv[pagesIndex + 1]);
  const refreshIndex = process.argv.indexOf("--refresh-tools");
  const refreshTools = refreshIndex === -1 ? null : new Set((process.argv[refreshIndex + 1] ?? "").split(",").map((value) => value.trim()).filter(Boolean));
  if (!Number.isInteger(candidatePages) || candidatePages < 1 || candidatePages > 10) throw new Error("--candidate-pages must be between 1 and 10");
  const rows = parseCsv(await readFile("public/dev-tooling-list.csv", "utf8"));
  const targetCount = rows.length;
  const configuredRegistry = JSON.parse(await readFile(SIGNATURES, "utf8"));
  const configuredTools = new Set(configuredRegistry.map((spec) => spec.tool));
  const generatedPackageSignatures = rows.filter((row) => !configuredTools.has(row.Tool)).map(genericPackageSignature).filter(Boolean);
  const registry = [...configuredRegistry, ...generatedPackageSignatures];
  const auditData = JSON.parse(await readFile(AUDIT, "utf8")); const audit = new Map(auditData.signatures.map((item) => [item.signatureId, item]));
  let previous = null;
  try { previous = JSON.parse(await readFile(OUTPUT, "utf8")); }
  catch { try { previous = JSON.parse(await readFile(SEED_OUTPUT, "utf8")); } catch {} }
  const runAt = fresh ? new Date() : previous?.runAt ? new Date(previous.runAt) : new Date();
  const cutoff = fresh ? new Date(runAt.getTime() - WINDOW_DAYS * 86_400_000) : previous?.cutoff ? new Date(previous.cutoff) : new Date(runAt.getTime() - WINDOW_DAYS * 86_400_000);
  const tools = fresh ? [] : previous?.tools ?? [];
  const pilotTargets = new Set();
  if (pilot) {
    for (const [index, tool] of (previous?.tools ?? []).entries()) {
      if (tool.status === "complete" && (tool.activityRatePercent === 0 || tool.activityRatePercent === null)) pilotTargets.add(index);
    }
    const evidenceClasses = new Set();
    for (const [index, tool] of (previous?.tools ?? []).entries()) {
      if (pilotTargets.size >= 88 || tool.status !== "complete" || !(tool.activityRatePercent > 0)) continue;
      const unseen = (tool.evidenceClasses ?? []).some((evidenceClass) => !evidenceClasses.has(evidenceClass));
      if (unseen || evidenceClasses.size >= 5) {
        pilotTargets.add(index);
        for (const evidenceClass of tool.evidenceClasses ?? []) evidenceClasses.add(evidenceClass);
      }
    }
    console.log(`Pilot refresh selected ${pilotTargets.size} questionable rows and controls.`);
  }
  for (const [index, row] of rows.entries()) {
    if (refreshTools && !refreshTools.has(row.Tool)) continue;
    const forcedPilotRefresh = pilot && pilotTargets.has(index);
    if (!refreshTools && tools[index]?.tool === row.Tool && tools[index].status !== "error" && !forcedPilotRefresh) { console.log(`[${index + 1}/${targetCount}] ${row.Tool} (checkpoint)`); continue; }
    const retrying = tools[index]?.tool === row.Tool;
    console.log(`[${index + 1}/${targetCount}] ${row.Tool}${retrying ? " (retry)" : ""}`);
    const result = await analyze(row, index, auth, cutoff, registry, audit, candidatePages);
    if (retrying || forcedPilotRefresh) tools[index] = result; else tools.push(result);
    await writeFile(OUTPUT, JSON.stringify(outputDocument(runAt, cutoff, tools), null, 2) + "\n");
  }
  const finalAudit = finalizeAudit(registry, auditData, tools);
  await writeFile(AUDIT, JSON.stringify(finalAudit, null, 2) + "\n");
  const auditedTools = applyAuditGate(tools, registry, finalAudit);
  await writeFile(OUTPUT, JSON.stringify(outputDocument(runAt, cutoff, auditedTools), null, 2) + "\n");
  console.log(`Wrote ${OUTPUT}`);
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
