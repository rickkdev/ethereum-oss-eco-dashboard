"use client";

import { useEffect, useMemo, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

type VersionResult = {
  method: string;
  status: string;
  verifiedRepositoryCount: number;
  activeRepositoryCount: number;
  ratePercent: number | null;
  sourceIds: string[];
};

type ComparisonRow = {
  rank: number;
  tool: string;
  evidenceClasses: string[];
  v1: VersionResult;
  v2: VersionResult;
  verifiedRepositoryDelta: number;
  rateDeltaPercentagePoints: number | null;
  confidenceIntervalsOverlap: boolean | null;
  statusChanged: boolean;
  removedMergedSource: boolean;
  explanation: string;
};

type ComparisonDocument = {
  sameMeasurementWindow: boolean;
  summary: {
    totalTools: number;
    statusChanges: number;
    mergedSourcesRemoved: number;
    newlyPublishable: number;
    noLongerPublishable: number;
    rateChangesAtLeastFivePoints: number;
  };
  rows: ComparisonRow[];
};

const PAGE_SIZE = 50;
const rate = (value: number | null) => value == null ? "N/A" : `${value.toFixed(2)}%`;
const delta = (value: number) => `${value > 0 ? "+" : ""}${value.toLocaleString()}`;

export default function ToolActivityVersionComparison() {
  const [data, setData] = useState<ComparisonDocument | null>(null);
  const [query, setQuery] = useState("");
  const [changedOnly, setChangedOnly] = useState(false);
  const [page, setPage] = useState(1);

  useEffect(() => {
    fetch("/tool-activity-v1-v2-comparison.json")
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json();
      })
      .then(setData)
      .catch(() => setData(null));
  }, []);

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return (data?.rows ?? []).filter((row) => {
      const changed = row.statusChanged || row.removedMergedSource || row.verifiedRepositoryDelta !== 0 || row.rateDeltaPercentagePoints !== 0;
      return (!changedOnly || changed) && (!needle || [row.tool, row.v1.method, row.v2.method, row.explanation].join(" ").toLowerCase().includes(needle));
    });
  }, [changedOnly, data, query]);

  if (!data) return null;
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const visibleRows = rows.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  return (
    <Card id="tool-activity-comparison" className="scroll-mt-6">
      <CardHeader className="border-b pb-5">
        <CardTitle>V1 vs V2 Activity Methodology</CardTitle>
        <CardDescription>
          Same 30-day window, so differences isolate the methodology. V2 uses one standardized Code Search-family cohort per tool and holds other discovery systems out as secondary validation.
        </CardDescription>
      </CardHeader>
      <CardContent className="pb-6 pt-5">
        <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
          {[
            ["Catalog tools", data.summary.totalTools],
            ["Status changes", data.summary.statusChanges],
            ["Merged sources removed", data.summary.mergedSourcesRemoved],
            ["≥5 point rate changes", data.summary.rateChangesAtLeastFivePoints],
          ].map(([label, value]) => (
            <div key={label} className="rounded-lg border bg-muted/20 p-3">
              <div className="font-mono text-xl font-semibold tabular-nums">{value}</div>
              <div className="text-xs text-muted-foreground">{label}</div>
            </div>
          ))}
        </div>

        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <input
            type="search"
            value={query}
            onChange={(event) => { setQuery(event.target.value); setPage(1); }}
            placeholder="Search tool or methodology…"
            aria-label="Search V1 and V2 comparison"
            className="h-9 w-full rounded-md border bg-background px-3 text-sm outline-none ring-offset-background placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring sm:max-w-sm"
          />
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <input type="checkbox" checked={changedOnly} onChange={(event) => { setChangedOnly(event.target.checked); setPage(1); }} />
            Show changed rows only
          </label>
        </div>

        <div className="overflow-x-auto rounded-xl border">
          <table className="w-full min-w-[1250px] text-left text-sm">
            <thead className="border-b bg-muted/50 text-[11px] uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-3 py-3 font-medium">Tool</th>
                <th className="px-3 py-3 font-medium">V1 sources</th>
                <th className="px-3 py-3 font-medium">V2 primary source</th>
                <th className="px-3 py-3 text-right font-medium">V1 verified</th>
                <th className="px-3 py-3 text-right font-medium">V2 verified</th>
                <th className="px-3 py-3 text-right font-medium">Sample Δ</th>
                <th className="px-3 py-3 text-right font-medium">V1 rate</th>
                <th className="px-3 py-3 text-right font-medium">V2 rate</th>
                <th className="px-3 py-3 text-right font-medium">Rate Δ</th>
                <th className="px-3 py-3 font-medium">Status</th>
                <th className="px-3 py-3 font-medium">Explanation</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {visibleRows.map((row) => (
                <tr key={row.rank} className="align-top hover:bg-muted/20">
                  <td className="px-3 py-3 font-medium"><span className="mr-2 font-mono text-[10px] text-muted-foreground">{row.rank}</span>{row.tool}</td>
                  <td className="px-3 py-3 font-mono text-[10px] text-muted-foreground">{row.v1.sourceIds.join(" + ") || "none"}</td>
                  <td className="px-3 py-3 font-mono text-[10px] text-muted-foreground">{row.v2.sourceIds.join(" + ") || "none"}</td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums">{row.v1.verifiedRepositoryCount}</td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums">{row.v2.verifiedRepositoryCount}</td>
                  <td className={`px-3 py-3 text-right font-mono tabular-nums ${row.verifiedRepositoryDelta < 0 ? "text-amber-700" : row.verifiedRepositoryDelta > 0 ? "text-emerald-700" : "text-muted-foreground"}`}>{delta(row.verifiedRepositoryDelta)}</td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums">{rate(row.v1.ratePercent)}</td>
                  <td className="px-3 py-3 text-right font-mono font-semibold tabular-nums">{rate(row.v2.ratePercent)}</td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums">{row.rateDeltaPercentagePoints == null ? "N/A" : `${row.rateDeltaPercentagePoints > 0 ? "+" : ""}${row.rateDeltaPercentagePoints.toFixed(2)} pp`}</td>
                  <td className="px-3 py-3 text-xs text-muted-foreground">{row.v1.status} → {row.v2.status}</td>
                  <td className="max-w-[300px] px-3 py-3 text-xs leading-5 text-muted-foreground">{row.explanation}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-4 flex items-center justify-between text-xs text-muted-foreground">
          <span>Showing {visibleRows.length ? (currentPage - 1) * PAGE_SIZE + 1 : 0}–{Math.min(currentPage * PAGE_SIZE, rows.length)} of {rows.length}</span>
          <div className="flex items-center gap-2">
            <button type="button" disabled={currentPage === 1} onClick={() => setPage((value) => Math.max(1, value - 1))} className="rounded-md border px-3 py-1.5 disabled:opacity-40">Previous</button>
            <span>Page {currentPage} of {pageCount}</span>
            <button type="button" disabled={currentPage === pageCount} onClick={() => setPage((value) => Math.min(pageCount, value + 1))} className="rounded-md border px-3 py-1.5 disabled:opacity-40">Next</button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
