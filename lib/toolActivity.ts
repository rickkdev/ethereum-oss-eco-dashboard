export const MINIMUM_PUBLISHABLE_REPOSITORIES = 30;

export type MeasurementStatus =
  | "publishable"
  | "insufficient_evidence"
  | "source_conflict"
  | "not_applicable"
  | "collection_error";

export type ConfidenceInterval = {
  low: number | null;
  high: number | null;
};

export type ActivitySource = {
  id: string;
  method: string;
  reportedCount?: number;
  retrievedCount: number;
  verifiedRepositoryCount: number;
  activeRepositoryCount: number;
  activityRatePercent: number | null;
  confidence95?: ConfidenceInterval;
  complete: boolean;
};

export type ToolActivity = {
  rank: number;
  tool: string;
  status?: "complete" | "unsupported" | "error";
  measurementStatus?: MeasurementStatus;
  applicabilityReason?: string | null;
  method: string;
  evidenceClasses: string[];
  retrievedCandidates?: number;
  analyzedRepositories?: number;
  activeRepositories?: number;
  excludedRepositories?: number;
  activityRatePercent?: number | null;
  observedRatePercent?: number | null;
  publishableRatePercent?: number | null;
  verifiedRepositoryCount?: number;
  activeRepositoryCount?: number;
  confidence95?: ConfidenceInterval;
  unsupportedReason?: string;
  error?: string;
  sources?: ActivitySource[];
};

export type NormalizedToolActivity = ToolActivity & {
  measurementStatus: MeasurementStatus;
  verifiedRepositoryCount: number;
  activeRepositoryCount: number;
  observedRatePercent: number | null;
  publishableRatePercent: number | null;
  sources: ActivitySource[];
};

export function normalizeToolActivity(row: ToolActivity): NormalizedToolActivity {
  const verifiedRepositoryCount = row.verifiedRepositoryCount ?? row.analyzedRepositories ?? 0;
  const activeRepositoryCount = row.activeRepositoryCount ?? row.activeRepositories ?? 0;
  const observedRatePercent = row.observedRatePercent ?? row.activityRatePercent ?? null;
  const measurementStatus = row.measurementStatus ?? (
    row.status === "unsupported" ? "not_applicable"
      : row.status === "error" ? "collection_error"
        : verifiedRepositoryCount < MINIMUM_PUBLISHABLE_REPOSITORIES ? "insufficient_evidence"
          : "publishable"
  );
  return {
    ...row,
    measurementStatus,
    verifiedRepositoryCount,
    activeRepositoryCount,
    observedRatePercent,
    publishableRatePercent: measurementStatus === "publishable"
      ? row.publishableRatePercent ?? observedRatePercent
      : null,
    sources: row.sources ?? [],
  };
}

export function activityRateLabel(row: NormalizedToolActivity) {
  if (row.measurementStatus !== "publishable") return "Insufficient evidence";
  if (row.activeRepositoryCount === 0) return `0 observed in ${row.verifiedRepositoryCount.toLocaleString()}`;
  return `${row.publishableRatePercent?.toFixed(2)}%`;
}

export function measurementStatusLabel(status: MeasurementStatus) {
  return status.replaceAll("_", " ");
}
