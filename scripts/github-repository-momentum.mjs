#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import process from "node:process";

const INPUT = "public/dev-tooling-list.csv";
const OUTPUT = "public/tool-repository-momentum.json";
const WINDOW_DAYS = 30;

function token() {
  if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN;
  return execFileSync("gh", ["auth", "token"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();
}

function parseCsv(source) {
  const records = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (character === '"') {
      if (quoted && source[index + 1] === '"') { field += '"'; index += 1; }
      else quoted = !quoted;
    } else if (character === "," && !quoted) {
      row.push(field); field = "";
    } else if ((character === "\n" || character === "\r") && !quoted) {
      if (character === "\r" && source[index + 1] === "\n") index += 1;
      row.push(field);
      if (row.some(Boolean)) records.push(row);
      row = []; field = "";
    } else field += character;
  }
  if (field || row.length) { row.push(field); records.push(row); }
  const [header, ...rows] = records;
  return rows.map((values) => Object.fromEntries(header.map((key, index) => [key, values[index] ?? ""])));
}

function repositoryFromUrl(value) {
  try {
    const url = new URL(value);
    if (url.hostname.toLowerCase() !== "github.com") return null;
    const [owner, rawName] = url.pathname.split("/").filter(Boolean);
    if (!owner || !rawName) return null;
    return `${owner}/${rawName.replace(/\.git$/, "")}`;
  } catch {
    return null;
  }
}

async function github(path, auth) {
  const response = await fetch(`https://api.github.com${path}`, {
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${auth}`,
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "ethereum-report-repository-momentum",
    },
  });
  if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
  return { payload: await response.json(), link: response.headers.get("link") ?? "" };
}

async function collectRepository(repository, cutoff, auth) {
  const dates = [];
  let page = 1;
  while (page <= 100) {
    const query = new URLSearchParams({
      since: cutoff.toISOString(),
      per_page: "100",
      page: String(page),
    });
    const { payload, link } = await github(`/repos/${repository}/commits?${query}`, auth);
    dates.push(...payload.map((commit) => commit.commit?.committer?.date ?? commit.commit?.author?.date).filter(Boolean));
    if (!link.includes('rel="next"')) break;
    page += 1;
  }
  const activeDays = new Set(dates.map((date) => date.slice(0, 10))).size;
  return {
    commits: dates.length,
    activeDays,
    activityRatePercent: Number(((activeDays / WINDOW_DAYS) * 100).toFixed(2)),
    truncated: page > 100,
  };
}

async function main() {
  const auth = token();
  const rows = parseCsv(await readFile(INPUT, "utf8"));
  const runAt = new Date();
  const cutoff = new Date(Date.UTC(
    runAt.getUTCFullYear(),
    runAt.getUTCMonth(),
    runAt.getUTCDate() - (WINDOW_DAYS - 1),
  ));
  let previous = { tools: [] };
  if (!process.argv.includes("--fresh")) {
    try { previous = JSON.parse(await readFile(OUTPUT, "utf8")); } catch {}
  }
  const sameWindow = previous.cutoff === cutoff.toISOString();
  const tools = sameWindow ? previous.tools : [];

  for (const [index, row] of rows.entries()) {
    if (tools[index]?.tool === row.Tool) continue;
    const repository = repositoryFromUrl(row["GitHub URL"]);
    let result;
    if (!repository) {
      result = {
        rank: index + 1,
        tool: row.Tool,
        repository: null,
        repositoryUrl: row["GitHub URL"] || null,
        status: "unavailable",
        reason: "No GitHub repository URL in the catalog",
        commits: null,
        activeDays: null,
        activityRatePercent: null,
      };
    } else {
      try {
        const activity = await collectRepository(repository, cutoff, auth);
        result = {
          rank: index + 1,
          tool: row.Tool,
          repository,
          repositoryUrl: `https://github.com/${repository}`,
          status: "complete",
          ...activity,
        };
      } catch (error) {
        result = {
          rank: index + 1,
          tool: row.Tool,
          repository,
          repositoryUrl: `https://github.com/${repository}`,
          status: "error",
          reason: error instanceof Error ? error.message : String(error),
          commits: null,
          activeDays: null,
          activityRatePercent: null,
        };
      }
    }
    tools[index] = result;
    console.log(`[${index + 1}/${rows.length}] ${row.Tool}: ${result.activityRatePercent ?? "N/A"}${result.activityRatePercent == null ? "" : "%"}`);
    await writeFile(OUTPUT, JSON.stringify({
      schemaVersion: 1,
      runAt: runAt.toISOString(),
      cutoff: cutoff.toISOString(),
      activityWindowDays: WINDOW_DAYS,
      methodology: "Percentage of the last 30 UTC calendar days with at least one commit in the cataloged GitHub repository's default branch history",
      limitations: [
        "This measures first-party repository momentum, not dependent-repository adoption.",
        "A day with one commit and a day with many commits receive equal weight.",
        "Tools without a cataloged GitHub repository remain unavailable.",
      ],
      tools,
    }, null, 2) + "\n");
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
