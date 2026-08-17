"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { activityRateLabel, normalizeToolActivity, type NormalizedToolActivity, type ToolActivity } from "@/lib/toolActivity";

type ToolActivityTableProps = {
  dataUrl?: string;
  version?: "V1" | "V2";
  id?: string;
};

export default function ToolActivityTable({
  dataUrl = "/tool-activity-v1.json",
  version = "V1",
  id = "tool-activity-v1",
}: ToolActivityTableProps) {
  const [rows, setRows] = useState<ToolActivity[]>([]);

  useEffect(() => {
    fetch(dataUrl)
      .then((response) => response.json())
      .then((data) => setRows(data.tools))
      .catch(() => setRows([]));
  }, [dataUrl]);

  const { sortedRows, scaleMaximum, statusCounts } = useMemo(() => {
    const normalized = rows.map(normalizeToolActivity);
    const sorted = normalized
      .filter((row) => row.measurementStatus === "publishable")
      .sort((a, b) => (b.publishableRatePercent ?? 0) - (a.publishableRatePercent ?? 0));
    const highestRate = Math.max(
      0,
      ...sorted.map((row) => row.publishableRatePercent ?? 0)
    );
    const statusCounts = normalized.reduce<Record<string, number>>((counts, row) => {
      counts[row.measurementStatus] = (counts[row.measurementStatus] ?? 0) + 1;
      return counts;
    }, {});
    return {
      sortedRows: sorted,
      scaleMaximum: Math.max(10, Math.ceil(highestRate / 10) * 10),
      statusCounts,
    };
  }, [rows]);

  if (!rows.length) return null;

  return (
    <Card id={id} className="scroll-mt-6">
      <CardHeader className="border-b pb-5">
        <CardTitle>30-Day Activity in Verified Dependent Repositories — {version}</CardTitle>
        <CardDescription>
          {version === "V1"
            ? "Original exploratory cohorts, including secondary-source merging where it was available. "
            : "Standardized Code Search-family cohorts; dependency-graph results are retained separately and never enlarge the headline denominator. "}
          Observed activity for tools with a defensible usage signature and at
          least 30 verified public repositories. {sortedRows.length.toLocaleString()} rates are publishable; {Number(statusCounts.insufficient_evidence ?? 0).toLocaleString()} have insufficient evidence, {Number(statusCounts.source_conflict ?? 0).toLocaleString()} have conflicting sources, and {Number(statusCounts.not_applicable ?? 0).toLocaleString()} are not applicable. See the evidence table for every catalog row.
        </CardDescription>
      </CardHeader>
      <CardContent className="pb-6">
        <div className="mb-3 flex items-center justify-between text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
          <span>Activity rate</span>
          <span>Scale: 0–{scaleMaximum}%</span>
        </div>
        <div className="max-h-[680px] overflow-y-auto rounded-xl border bg-muted/20 p-3 sm:p-4">
          <div className="grid grid-cols-1 gap-x-8 gap-y-4 lg:grid-cols-2">
            {sortedRows.map((row, index) => {
              const rate = row.publishableRatePercent;
              const barWidth = rate === null ? 0 : (rate / scaleMaximum) * 100;

              return (
                <div key={row.rank} className="min-w-0">
                  <div className="mb-1.5 flex items-baseline justify-between gap-3">
                    <div className="flex min-w-0 items-baseline gap-2">
                      <span className="w-5 shrink-0 text-right font-mono text-[10px] text-muted-foreground">
                        {index + 1}
                      </span>
                      <span className="truncate text-sm font-medium" title={`${row.tool} (${row.method})`}>
                        {row.tool}{" "}
                        <span className="font-normal text-muted-foreground">({row.method})</span>
                      </span>
                      {row.evidenceClasses?.map((evidenceClass) => (
                        <span key={evidenceClass} className="shrink-0 rounded-full border bg-background px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wide text-muted-foreground">
                          {evidenceClass}
                        </span>
                      ))}
                    </div>
                    <span className="shrink-0 font-mono text-sm font-semibold tabular-nums text-emerald-700">
                      {activityRateLabel(row as NormalizedToolActivity)}
                    </span>
                  </div>
                  <div
                    className="ml-7 h-2.5 overflow-hidden rounded-full bg-emerald-100"
                    role="progressbar"
                    aria-label={`${row.tool} activity rate`}
                    aria-valuemin={0}
                    aria-valuemax={scaleMaximum}
                    aria-valuenow={rate ?? undefined}
                  >
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-400 transition-[width] duration-500"
                      style={{ width: `${Math.max(0, Math.min(100, barWidth))}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
