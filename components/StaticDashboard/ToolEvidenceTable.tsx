"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { activityRateLabel, measurementStatusLabel, normalizeToolActivity, type MeasurementStatus, type NormalizedToolActivity, type ToolActivity } from "@/lib/toolActivity";

export default function ToolEvidenceTable() {
  const [rows, setRows] = useState<ToolActivity[]>([]);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | MeasurementStatus>("all");

  useEffect(() => {
    fetch("/tool-activity-final.json")
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json();
      })
      .then((data) => setRows(data.tools ?? []))
      .catch(() => setRows([]));
  }, []);

  const filteredRows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return rows
      .map(normalizeToolActivity)
      .filter((row) => {
        if (filter !== "all" && row.measurementStatus !== filter) return false;
        return !needle || [row.tool, row.method, ...row.evidenceClasses]
          .join(" ")
          .toLowerCase()
          .includes(needle);
      })
      .sort((left, right) => {
        const leftPublished = left.measurementStatus === "publishable";
        const rightPublished = right.measurementStatus === "publishable";
        if (leftPublished !== rightPublished) return leftPublished ? -1 : 1;
        if (leftPublished && rightPublished) return (right.publishableRatePercent ?? 0) - (left.publishableRatePercent ?? 0);
        return left.tool.localeCompare(right.tool);
      });
  }, [filter, query, rows]);
  const measuredCount = rows.map(normalizeToolActivity).filter((row) => row.measurementStatus === "publishable").length;

  if (!rows.length) return null;

  return (
    <Card id="tool-evidence" className="scroll-mt-6">
      <CardHeader className="border-b pb-5">
        <CardTitle>30-Day Activity in Verified Usage Repositories</CardTitle>
        <CardDescription>
          One consolidated table for all {rows.length.toLocaleString()} catalog tools. {measuredCount.toLocaleString()} meet
          the publication threshold; every other row remains visible with an explicit evidence status. Foundry and plain Hardhat use the focused ten-page rerun.
        </CardDescription>
      </CardHeader>
      <CardContent className="pb-6 pt-5">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search tool, method, or evidence…"
            aria-label="Search activity evidence"
            className="h-9 w-full rounded-md border bg-background px-3 text-sm outline-none ring-offset-background placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring sm:max-w-sm"
          />
          <div className="flex gap-1 rounded-lg border bg-muted/30 p-1" aria-label="Evidence status filter">
            {(["all", "publishable", "insufficient_evidence", "source_conflict", "not_applicable", "collection_error"] as const).map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => setFilter(value)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize transition-colors ${filter === value ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
              >
                {value === "all" ? value : measurementStatusLabel(value)}
              </button>
            ))}
          </div>
        </div>

        <div className="max-h-[720px] overflow-auto rounded-xl border">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="sticky top-0 z-10 border-b bg-muted text-[11px] uppercase tracking-wide text-muted-foreground shadow-sm">
              <tr>
                <th className="px-3 py-3 font-medium">Tool</th>
                <th className="px-3 py-3 font-medium">Status</th>
                <th className="px-3 py-3 font-medium">Evidence</th>
                <th className="px-3 py-3 font-medium">Verified usage method</th>
                <th className="px-3 py-3 text-right font-medium">30-day rate</th>
                <th className="px-3 py-3 text-right font-medium">95% CI</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {filteredRows.map((row) => {
                const reason = row.measurementStatus === "not_applicable" ? row.applicabilityReason ?? row.unsupportedReason ?? row.method
                  : row.measurementStatus === "source_conflict" ? "Source-specific 95% confidence intervals do not overlap; the combined rate is withheld."
                    : row.error ?? row.method;
                return (
                  <tr key={row.rank} className="align-top hover:bg-muted/20">
                    <td className="px-3 py-3">
                      <div className="flex gap-2">
                        <span className="w-7 shrink-0 text-right font-mono text-[10px] text-muted-foreground">{row.rank}</span>
                        <span className="font-medium">{row.tool}</span>
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <span className="whitespace-nowrap rounded-full border bg-background px-2 py-1 text-[10px] font-medium capitalize text-muted-foreground">
                        {measurementStatusLabel(row.measurementStatus)}
                      </span>
                    </td>
                    <td className="px-3 py-3">
                      {row.evidenceClasses.length ? (
                        <div className="flex flex-wrap gap-1">
                          {row.evidenceClasses.map((evidence) => (
                            <span key={evidence} className="rounded-full border bg-background px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wide text-muted-foreground">{evidence}</span>
                          ))}
                        </div>
                      ) : <span className="text-muted-foreground">none</span>}
                    </td>
                    <td className="max-w-[340px] px-3 py-3 text-xs leading-5 text-muted-foreground" title={reason}>{reason}</td>
                    <td className="px-3 py-3 text-right font-mono font-semibold tabular-nums">
                      {activityRateLabel(row as NormalizedToolActivity)}
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-xs tabular-nums text-muted-foreground">
                      {row.confidence95?.low == null || row.confidence95?.high == null
                        ? "N/A"
                        : `${row.confidence95.low.toFixed(2)}–${row.confidence95.high.toFixed(2)}%`}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="mt-3 text-xs text-muted-foreground">Showing {filteredRows.length.toLocaleString()} tools</div>
      </CardContent>
    </Card>
  );
}
