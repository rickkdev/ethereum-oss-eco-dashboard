"use client";

import { useEffect, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

type Confidence = { low: number; high: number };
type FocusTool = {
  method: string;
  query?: string;
  pagesRetrieved?: number;
  retrievedCandidates?: number;
  verifiedRepositoryCount: number;
  activeRepositoryCount: number;
  activityRatePercent: number;
  confidence95: Confidence;
  pluginOnlyCandidates?: number;
  sourceVerifiedRepositoryCount?: number;
};
type FocusDocument = {
  runAt: string;
  cutoff: string;
  methodology: string;
  sampleSizePerTool?: number;
  tools: { foundry: FocusTool; hardhat: FocusTool };
  comparison: { activityRateDeltaPercentagePoints: number; foundryToHardhatActivityRatio: number; sharedRepositoryCount: number };
};

function MetricRow({ label, discovery, result }: { label: string; discovery: FocusTool; result: FocusTool }) {
  return (
    <tr className="border-t">
      <td className="px-3 py-3 font-medium">{label}</td>
      <td className="px-3 py-3 text-xs text-muted-foreground">{discovery.method}</td>
      <td className="px-3 py-3 text-right font-mono tabular-nums">{discovery.retrievedCandidates?.toLocaleString() ?? "—"}</td>
      <td className="px-3 py-3 text-right font-mono tabular-nums">{discovery.verifiedRepositoryCount.toLocaleString()}</td>
      <td className="px-3 py-3 text-right font-mono tabular-nums">{result.verifiedRepositoryCount.toLocaleString()}</td>
      <td className="px-3 py-3 text-right font-mono tabular-nums text-emerald-700">{result.activeRepositoryCount.toLocaleString()}</td>
      <td className="px-3 py-3 text-right font-mono font-semibold tabular-nums">{result.activityRatePercent.toFixed(2)}%</td>
      <td className="px-3 py-3 text-right font-mono text-xs tabular-nums text-muted-foreground">{result.confidence95.low.toFixed(2)}–{result.confidence95.high.toFixed(2)}%</td>
    </tr>
  );
}

export default function FoundryHardhatComparison() {
  const [v1, setV1] = useState<FocusDocument | null>(null);
  const [v2, setV2] = useState<FocusDocument | null>(null);

  useEffect(() => {
    Promise.all([
      fetch("/foundry-hardhat-focus-v1.json").then((response) => response.json()),
      fetch("/foundry-hardhat-focus-v2.json").then((response) => response.json()),
    ]).then(([nextV1, nextV2]) => { setV1(nextV1); setV2(nextV2); }).catch(() => { setV1(null); setV2(null); });
  }, []);

  if (!v1 || !v2) return null;
  return (
    <Card id="foundry-hardhat-focus" className="scroll-mt-6">
      <CardHeader className="border-b pb-5">
        <CardTitle>Foundry vs Plain Hardhat — 30-Day Repository Activity</CardTitle>
        <CardDescription>
          One final comparison using ten Code Search pages per tool, exact default-branch verification, and equal deterministic samples of {v2.sampleSizePerTool} repositories. Hardhat requires the literal <code>hardhat</code> package key; plugin-only packages never qualify.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5 pb-6 pt-5">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            ["Plain Hardhat verified", v1.tools.hardhat.verifiedRepositoryCount],
            ["Plugin-only rejected", v1.tools.hardhat.pluginOnlyCandidates ?? 0],
            ["Final sample per tool", v2.sampleSizePerTool ?? 0],
            ["Foundry / Hardhat rate", `${v2.comparison.foundryToHardhatActivityRatio.toFixed(2)}×`],
          ].map(([label, value]) => (
            <div key={label} className="rounded-lg border bg-muted/20 p-3">
              <div className="font-mono text-xl font-semibold tabular-nums">{value}</div>
              <div className="text-xs text-muted-foreground">{label}</div>
            </div>
          ))}
        </div>

        <section>
          <p className="mb-3 text-xs leading-5 text-muted-foreground">
            The discovery columns show the complete verified search cohorts. Activity is calculated from equal {v2.sampleSizePerTool}-repository samples so neither tool receives a larger activity denominator. This measures cohort freshness, not market share.
          </p>
          <div className="overflow-x-auto rounded-xl border">
            <table className="w-full min-w-[1050px] text-left text-sm">
              <thead className="bg-muted/50 text-[11px] uppercase tracking-wide text-muted-foreground"><tr><th className="px-3 py-3">Tool</th><th className="px-3 py-3">Exact usage evidence</th><th className="px-3 py-3 text-right">Candidates</th><th className="px-3 py-3 text-right">Verified available</th><th className="px-3 py-3 text-right">Balanced sample</th><th className="px-3 py-3 text-right">Active</th><th className="px-3 py-3 text-right">30-day rate</th><th className="px-3 py-3 text-right">95% CI</th></tr></thead>
              <tbody>
                <MetricRow label="Foundry" discovery={v1.tools.foundry} result={v2.tools.foundry} />
                <MetricRow label="Hardhat" discovery={v1.tools.hardhat} result={v2.tools.hardhat} />
              </tbody>
            </table>
          </div>
        </section>
      </CardContent>
    </Card>
  );
}
