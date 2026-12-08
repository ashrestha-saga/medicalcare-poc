/**
 * Tenant feature flag for due-date auto-assign cron.
 * Schema: Tenant.featureFlags JSON
 * `{ "autoAssignDuties": true, "autoAssignHorizonDays": 7 }`
 */
export type AutoAssignDutiesFlags = {
  autoAssignDuties?: boolean;
  /** Days ahead of dueAt to include (overdue always included). Default 7. */
  autoAssignHorizonDays?: number;
};

const DEFAULT_HORIZON_DAYS = 7;
const MAX_HORIZON_DAYS = 90;

export function parseAutoAssignDutiesFlags(raw: unknown): AutoAssignDutiesFlags {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const obj = raw as Record<string, unknown>;
  const horizonRaw = obj.autoAssignHorizonDays;
  const horizon =
    typeof horizonRaw === "number" && Number.isFinite(horizonRaw)
      ? Math.min(MAX_HORIZON_DAYS, Math.max(0, Math.floor(horizonRaw)))
      : undefined;
  return {
    autoAssignDuties: obj.autoAssignDuties === true,
    autoAssignHorizonDays: horizon,
  };
}

export function isAutoAssignDutiesEnabled(featureFlags: unknown): boolean {
  return parseAutoAssignDutiesFlags(featureFlags).autoAssignDuties === true;
}

export function autoAssignHorizonDays(featureFlags: unknown): number {
  return parseAutoAssignDutiesFlags(featureFlags).autoAssignHorizonDays ?? DEFAULT_HORIZON_DAYS;
}
