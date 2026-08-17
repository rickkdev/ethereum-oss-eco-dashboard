import assert from "node:assert/strict";
import test from "node:test";

import {
  activitySummary,
  confidenceIntervalsOverlap,
  declaresGitDependency,
  declaresHardhat,
  deterministicSample,
  exclusionReason,
  hasExactBasename,
  matchesExactToken,
  measurementStatus,
  nearestPackageJsonPaths,
  wilsonInterval,
} from "./tool-activity-lib.mjs";

test("signature helpers reject near filenames and partial artifact tokens", () => {
  assert.equal(hasExactBasename("contracts/foundry.toml", ["foundry.toml"]), true);
  assert.equal(hasExactBasename("contracts/foundry.toml_deploy", ["foundry.toml"]), false);
  assert.equal(matchesExactToken("image: nethermind/nethermind:latest", "nethermind/nethermind"), true);
  assert.equal(matchesExactToken("image: fake-nethermind/nethermind-helper", "nethermind/nethermind"), false);
});

test("deterministicSample is stable and bounded", () => {
  const items = Array.from({ length: 20 }, (_, index) => ({ fullName: `owner/repo-${index}` }));
  assert.deepEqual(deterministicSample(items, 5, "seed"), deterministicSample(items, 5, "seed"));
  assert.equal(deterministicSample(items, 5, "seed").length, 5);
  assert.notDeepEqual(deterministicSample(items, 5, "seed"), deterministicSample(items, 5, "other"));
});

test("nearestPackageJsonPaths walks from config to root", () => {
  assert.deepEqual(nearestPackageJsonPaths("packages/contracts/hardhat.config.ts"), [
    "packages/contracts/package.json",
    "packages/package.json",
    "package.json",
  ]);
  assert.deepEqual(nearestPackageJsonPaths("hardhat.config.js"), ["package.json"]);
});

test("declaresHardhat accepts standard dependency sections only", () => {
  assert.equal(declaresHardhat({ devDependencies: { hardhat: "^3.0.0" } }), true);
  assert.equal(declaresHardhat({ dependencies: { "@nomicfoundation/hardhat-ethers": "latest" } }), false);
});

test("exclusionReason applies filters in a stable order", () => {
  assert.equal(exclusionReason({ isFork: true, isArchived: true }), "fork");
  assert.equal(exclusionReason({ isFork: false, isArchived: false, isDisabled: false, isMirror: false, isTemplate: false, defaultBranchRef: { target: { committedDate: "2026-08-01T00:00:00Z" } } }), null);
  assert.equal(exclusionReason(null), "metadata_unavailable");
});

test("activitySummary treats the cutoff as inclusive and excludes rejected records", () => {
  const cutoff = new Date("2026-07-04T00:00:00Z");
  const result = activitySummary([
    { included: true, latestDefaultBranchCommitAt: "2026-07-04T00:00:00Z" },
    { included: true, latestDefaultBranchCommitAt: "2026-07-03T23:59:59Z" },
    { included: false, latestDefaultBranchCommitAt: "2026-08-01T00:00:00Z" },
  ], cutoff);
  assert.equal(result.verifiedRepositories, 2);
  assert.equal(result.activeRepositories, 1);
  assert.equal(result.activityRatePercent, 50);
});

test("wilsonInterval handles empty and known samples", () => {
  assert.deepEqual(wilsonInterval(0, 0), { low: null, high: null });
  const interval = wilsonInterval(50, 100);
  assert.ok(interval.low > 0.4 && interval.low < 0.41);
  assert.ok(interval.high > 0.59 && interval.high < 0.6);
});

test("measurementStatus separates applicability, sample size, conflicts, and errors", () => {
  assert.equal(measurementStatus({ hasSignature: false, verifiedRepositoryCount: 0 }), "not_applicable");
  assert.equal(measurementStatus({ hasSignature: true, collectionError: "rate limited", verifiedRepositoryCount: 0 }), "collection_error");
  assert.equal(measurementStatus({ hasSignature: true, verifiedRepositoryCount: 29 }), "insufficient_evidence");
  assert.equal(measurementStatus({ hasSignature: true, verifiedRepositoryCount: 30 }), "publishable");
  assert.equal(measurementStatus({
    hasSignature: true,
    verifiedRepositoryCount: 80,
    sources: [
      { verifiedRepositoryCount: 40, confidence95: { low: 1, high: 8 } },
      { verifiedRepositoryCount: 40, confidence95: { low: 20, high: 35 } },
    ],
  }), "source_conflict");
});

test("confidence intervals that touch are not classified as conflicting", () => {
  assert.equal(confidenceIntervalsOverlap({ low: 1, high: 5 }, { low: 5, high: 9 }), true);
  assert.equal(confidenceIntervalsOverlap({ low: 1, high: 4.99 }, { low: 5, high: 9 }), false);
});

test("git dependency verification accepts dependency declarations but rejects metadata and docs", () => {
  const repository = "owner/tool";
  assert.equal(declaresGitDependency("package.json", JSON.stringify({ dependencies: { tool: "git+https://github.com/owner/tool.git" } }), repository), true);
  assert.equal(declaresGitDependency("package.json", JSON.stringify({ repository: "https://github.com/owner/tool" }), repository), false);
  assert.equal(declaresGitDependency(".gitmodules", "url = https://github.com/owner/tool.git", repository), true);
  assert.equal(declaresGitDependency("Cargo.toml", 'tool = { git = "https://github.com/owner/tool" }', repository), true);
  assert.equal(declaresGitDependency("README.md", "Install https://github.com/owner/tool", repository), false);
});
