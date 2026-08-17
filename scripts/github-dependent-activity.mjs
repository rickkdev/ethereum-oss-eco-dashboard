#!/usr/bin/env node

import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright-core";

const CHROME = process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const MAX_INPUTS = 1_000;
const API_VERSION = "2022-11-28";

function resolveGitHubToken() {
  if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN;
  try {
    return execFileSync("gh", ["auth", "token"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return undefined;
  }
}

function usage(message) {
  if (message) console.error(`Error: ${message}\n`);
  console.error(`Usage:
  GITHUB_TOKEN=... pnpm dependents -- <repo-url|package> [repo-url|package ...]
  GITHUB_TOKEN=... pnpm dependents -- --input repos.txt --output data/dependent-activity

Options:
  --input <file>       Newline-delimited GitHub repositories (URLs or owner/repo)
  --output <dir>       Output directory (default: data/dependent-activity)
  --max-dependents <n> Stop after n dependents per tool (useful for testing)
  --headed             Show the Chrome window
  --help               Show this help

Accepts at most ${MAX_INPUTS} source repositories. The token only needs read access
to public repository contents.`);
  process.exit(message ? 1 : 0);
}

function parseArgs(argv) {
  const options = { output: "data/dependent-activity", headed: false, repositories: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--") continue;
    if (arg === "--help") usage();
    else if (arg === "--headed") options.headed = true;
    else if (arg === "--input") options.input = argv[++i];
    else if (arg === "--output") options.output = argv[++i];
    else if (arg === "--max-dependents") options.maxDependents = Number(argv[++i]);
    else if (arg.startsWith("--")) usage(`Unknown option: ${arg}`);
    else options.repositories.push(arg);
  }
  if (options.maxDependents !== undefined && (!Number.isInteger(options.maxDependents) || options.maxDependents < 1)) {
    usage("--max-dependents must be a positive integer");
  }
  return options;
}

function normalizeRepository(value) {
  const [repositoryValue, expectedPackage] = value.trim().split("|").map((part) => part.trim());
  const cleaned = repositoryValue.replace(/\.git$/, "").replace(/\/$/, "");
  const match = cleaned.match(/^(?:https?:\/\/github\.com\/)?([^/\s]+)\/([^/?#\s]+)$/i);
  if (!match) throw new Error(`Invalid GitHub repository: ${value}`);
  return { owner: match[1], repo: match[2], fullName: `${match[1]}/${match[2]}`, expectedPackage: expectedPackage || null };
}

function numberFromText(text) {
  const normalized = text.replace(/,/g, "").trim();
  const match = normalized.match(/([\d.]+)\s*([kKmM])?/);
  if (!match) return 0;
  const multiplier = match[2]?.toLowerCase() === "m" ? 1_000_000 : match[2]?.toLowerCase() === "k" ? 1_000 : 1;
  return Math.round(Number(match[1]) * multiplier);
}

async function inspectPackage(page, url, name) {
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60_000 });
  const count = await page.locator('a[href*="dependent_type=REPOSITORY"]').first().textContent();
  return { name, url: page.url(), repositoryCount: numberFromText(count ?? "0") };
}

async function findLargestPackage(page, source) {
  const baseUrl = `https://github.com/${source.fullName}/network/dependents`;
  await page.goto(baseUrl, { waitUntil: "domcontentloaded", timeout: 60_000 });

  if (page.url().includes("/login")) throw new Error("GitHub requested login while loading dependents");
  const packageLinks = await page.locator('a.select-menu-item[href*="package_id="]').evaluateAll((links) =>
    links.map((link) => ({
      name: link.textContent?.trim() || "unknown",
      url: new URL(link.getAttribute("href"), window.location.origin).href,
    }))
  );
  const currentName = (await page.locator("p[role=status] strong").first().textContent())?.trim() || source.repo;
  const candidates = [{ name: currentName, url: baseUrl }, ...packageLinks]
    .filter((item, index, all) => all.findIndex((other) => other.url === item.url) === index);

  if (candidates.length === 0) throw new Error("No package choices found on the dependents page");
  const results = [];
  for (const [index, candidate] of candidates.entries()) {
    process.stdout.write(`  package ${index + 1}/${candidates.length}: ${candidate.name}\r`);
    results.push(await inspectPackage(page, candidate.url, candidate.name));
  }
  process.stdout.write("\n");
  if (source.expectedPackage) {
    const exact = results.find((candidate) => candidate.name.toLowerCase() === source.expectedPackage.toLowerCase());
    if (!exact) throw new Error(`Package ${source.expectedPackage} was not found; available packages: ${results.map((item) => item.name).join(", ")}`);
    return exact;
  }
  return results.sort((a, b) => b.repositoryCount - a.repositoryCount)[0];
}

async function collectDependents(page, selectedPackage, limit) {
  let nextUrl = selectedPackage.url;
  const repositories = new Map();
  const visited = new Set();

  while (nextUrl && !visited.has(nextUrl) && (!limit || repositories.size < limit)) {
    visited.add(nextUrl);
    await page.goto(nextUrl, { waitUntil: "domcontentloaded", timeout: 60_000 });
    const items = await page.locator('[data-test-id="dg-repo-pkg-dependent"] a[data-hovercard-type="repository"]').evaluateAll((links) =>
      links.map((link) => ({
        fullName: link.getAttribute("href")?.replace(/^\//, "") || "",
        url: new URL(link.getAttribute("href"), window.location.origin).href,
      }))
    );
    for (const item of items) if (item.fullName) repositories.set(item.fullName.toLowerCase(), item);
    process.stdout.write(`  collected ${repositories.size}/${selectedPackage.repositoryCount || "?"} dependents\r`);
    if (limit && repositories.size >= limit) break;
    const next = page.locator('[data-test-selector="pagination"] a:has-text("Next")').first();
    nextUrl = (await next.count()) ? await next.getAttribute("href") : null;
    if (nextUrl) nextUrl = new URL(nextUrl, "https://github.com").href;
  }
  process.stdout.write("\n");
  return [...repositories.values()].slice(0, limit || undefined);
}

async function latestCommit(repository, token, sourceOwner) {
  const headers = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": API_VERSION,
    "User-Agent": "ethereum-report-dependent-activity",
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  const metadataResponse = await fetch(`https://api.github.com/repos/${repository.fullName}`, { headers });
  if (!metadataResponse.ok) return { ...repository, lastCommit: null, status: "error", error: `${metadataResponse.status} ${metadataResponse.statusText}` };
  const metadata = await metadataResponse.json();
  const exclusionReason = repository.fullName.split("/")[0].toLowerCase() === sourceOwner.toLowerCase() ? "vendor_owned"
    : metadata.fork ? "fork"
    : metadata.archived ? "archived"
    : metadata.disabled ? "disabled"
    : metadata.mirror_url ? "mirror"
    : metadata.is_template ? "template"
    : null;
  if (exclusionReason) return { ...repository, lastCommit: null, status: "excluded", exclusionReason };
  const response = await fetch(`https://api.github.com/repos/${repository.fullName}/commits?per_page=1`, { headers });
  if (response.status === 409) return { ...repository, lastCommit: null, status: "empty" };
  if (!response.ok) {
    const remaining = response.headers.get("x-ratelimit-remaining");
    const detail = remaining === "0" ? "GitHub API rate limit exhausted; set GITHUB_TOKEN" : `${response.status} ${response.statusText}`;
    return { ...repository, lastCommit: null, status: "error", error: detail };
  }
  const [commit] = await response.json();
  return {
    ...repository,
    lastCommit: commit?.commit?.committer?.date ?? commit?.commit?.author?.date ?? null,
    lastCommitUrl: commit?.html_url ?? null,
    status: commit ? "ok" : "empty",
  };
}

async function mapConcurrent(items, concurrency, task, onResult) {
  let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      const result = await task(items[index]);
      await onResult(result, index);
    }
  }));
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.input) {
    const source = await readFile(options.input, "utf8");
    options.repositories.push(...source.split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !line.startsWith("#")));
  }
  const sources = options.repositories.map(normalizeRepository);
  if (!sources.length) usage("Provide at least one repository");
  if (sources.length > MAX_INPUTS) usage(`At most ${MAX_INPUTS} repositories are allowed`);
  const githubToken = resolveGitHubToken();
  console.log(githubToken ? "Using authenticated GitHub API access." : "Warning: using anonymous GitHub API access.");

  await mkdir(options.output, { recursive: true });
  const browser = await chromium.launch({ executablePath: CHROME, headless: !options.headed });
  const context = await browser.newContext({ userAgent: "Mozilla/5.0 dependent-activity-research" });
  const page = await context.newPage();
  const summaries = [];

  try {
    for (const [sourceIndex, source] of sources.entries()) {
      console.log(`\n[${sourceIndex + 1}/${sources.length}] ${source.fullName}`);
      const outputPath = path.join(options.output, `${source.owner}__${source.repo}.json`);
      const result = {
        schemaVersion: 1,
        sourceRepository: { ...source, url: `https://github.com/${source.fullName}` },
        collectedAt: new Date().toISOString(),
        selectedPackage: null,
        discoveredDependentCount: 0,
        dependents: [],
      };
      try {
        result.selectedPackage = await findLargestPackage(page, source);
        const dependents = await collectDependents(page, result.selectedPackage, options.maxDependents);
        result.discoveredDependentCount = dependents.length;
        let completed = 0;
        await mapConcurrent(dependents, 8, (repo) => latestCommit(repo, githubToken, source.owner), async (repo, index) => {
          result.dependents[index] = repo;
          completed += 1;
          process.stdout.write(`  commit dates ${completed}/${dependents.length}\r`);
          if (completed % 25 === 0) await writeFile(outputPath, JSON.stringify(result, null, 2) + "\n");
        });
        process.stdout.write("\n");
        result.dependents = result.dependents.filter(Boolean);
      } catch (error) {
        result.error = error instanceof Error ? error.message : String(error);
        console.error(`  failed: ${result.error}`);
      }
      await writeFile(outputPath, JSON.stringify(result, null, 2) + "\n");
      summaries.push({ sourceRepository: source.fullName, output: outputPath, error: result.error });
    }
  } finally {
    await browser.close();
  }
  await writeFile(path.join(options.output, "run-summary.json"), JSON.stringify({ collectedAt: new Date().toISOString(), repositories: summaries }, null, 2) + "\n");
  console.log(`\nDone. JSON written to ${options.output}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
