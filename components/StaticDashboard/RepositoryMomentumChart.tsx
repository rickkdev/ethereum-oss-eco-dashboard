"use client";

import { useEffect, useMemo, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

type MomentumRow = {
  rank: number;
  tool: string;
  repository: string | null;
  repositoryUrl: string | null;
  status: "complete" | "unavailable" | "error";
  commits: number | null;
  activeDays: number | null;
  activityRatePercent: number | null;
  reason?: string;
};

type MomentumDocument = {
  runAt: string;
  activityWindowDays: number;
  tools: MomentumRow[];
};

export default function RepositoryMomentumChart() {
  const [data, setData] = useState<MomentumDocument | null>(null);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    fetch("/tool-repository-momentum.json")
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json();
      })
      .then(setData)
      .catch(() => setData(null));
  }, []);

  const rows = useMemo(() => [...(data?.tools ?? [])]
    .filter((row) => row.activityRatePercent !== null)
    .sort((a, b) => (b.activityRatePercent ?? 0) - (a.activityRatePercent ?? 0) || a.tool.localeCompare(b.tool)), [data]);
  const visibleRows = showAll ? rows : rows.slice(0, 100);
  const unavailable = (data?.tools.length ?? 0) - rows.length;

  if (!data?.tools.length) return null;

  return (
    <Card id="repository-momentum" className="scroll-mt-6">
      <CardHeader className="border-b pb-5">
        <CardTitle>30-Day Repository Commit Consistency</CardTitle>
        <CardDescription>
          The percentage of the last {data.activityWindowDays} days on which a tool&apos;s own GitHub repository had at least one commit. Multiple commits on the same day count as one active day. This measures first-party maintenance, not activity in repositories that depend on the tool. Measured for {rows.length.toLocaleString()} repositories; {unavailable.toLocaleString()} tools have no readable cataloged repository.
        </CardDescription>
      </CardHeader>
      <CardContent className="pb-6 pt-5">
        <div className="max-h-[720px] overflow-y-auto rounded-xl border bg-muted/20 p-3 sm:p-4">
          <div className="grid grid-cols-1 gap-x-8 gap-y-4 lg:grid-cols-2">
            {visibleRows.map((row, index) => (
              <div key={`${row.rank}-${row.tool}`} className="min-w-0">
                <div className="mb-1.5 flex items-baseline justify-between gap-3">
                  <div className="flex min-w-0 items-baseline gap-2">
                    <span className="w-6 shrink-0 text-right font-mono text-[10px] text-muted-foreground">{index + 1}</span>
                    <a href={row.repositoryUrl ?? undefined} target="_blank" rel="noreferrer" className="truncate text-sm font-medium hover:underline" title={`${row.tool} — ${row.repository ?? "No repository"}`}>{row.tool}</a>
                  </div>
                  <span className="shrink-0 font-mono text-sm font-semibold tabular-nums text-violet-700">{row.activityRatePercent?.toFixed(2)}%</span>
                </div>
                <div className="ml-8 h-2.5 overflow-hidden rounded-full bg-violet-100" role="progressbar" aria-label={`${row.tool} repository momentum`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={row.activityRatePercent ?? undefined}>
                  <div className="h-full rounded-full bg-gradient-to-r from-violet-600 to-fuchsia-400" style={{ width: `${row.activityRatePercent ?? 0}%` }} />
                </div>
                <div className="ml-8 mt-1 font-mono text-[10px] text-muted-foreground">{row.activeDays}/30 active days · {row.commits?.toLocaleString()} commits observed</div>
              </div>
            ))}
          </div>
        </div>
        {rows.length > 100 && (
          <button type="button" onClick={() => setShowAll((value) => !value)} className="mt-4 rounded-md border px-3 py-1.5 text-xs font-medium hover:bg-muted">
            {showAll ? "Show top 100" : `Show all ${rows.length.toLocaleString()} repositories`}
          </button>
        )}
      </CardContent>
    </Card>
  );
}
