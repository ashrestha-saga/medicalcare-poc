import { randomUUID } from "node:crypto";
import type { Prisma, ServiceRequestState } from "@prisma/client";
import { OPEN_REQUEST_STATES } from "@/constants/serviceRequest";
import type { ClinicSessionUser, TenantContext } from "@/interfaces";
import { ALL_PERMISSIONS } from "@/constants/permissions";
import {
  autoAssignHorizonDays,
  isAutoAssignDutiesEnabled,
} from "@/lib/features/autoAssignDuties";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { runWithoutTenantAsync } from "@/lib/auth/tenantStore";
import {
  isExecutorAllocatable,
  loadTenantContractOrgSets,
} from "@/services/contracts/executorSyncService";
import { serviceTypeForDuty } from "@/services/dueDates/dutyDisplay";
import { enqueueDispatchTargets } from "@/services/jobs/dispatchOutboxEnqueue";
import { serviceRequestService } from "@/services/requests/serviceRequestService";
import { recordAudit } from "@/services/audit/auditService";
import { actorFromTenant } from "@/lib/auth/actorContext";

const BOARD_OPEN_STATES = [
  ...OPEN_REQUEST_STATES,
  "scheduled",
] as const satisfies readonly ServiceRequestState[];

/** Duties per DB page (oldest dueAt first). */
const DEFAULT_PAGE_SIZE = 100;
/** Stop starting new work after this many ms (HTTP-safe). */
const DEFAULT_TIME_BUDGET_MS = 30_000;

export type DueDateAutoAssignJobOptions = {
  pageSize?: number;
  timeBudgetMs?: number;
  now?: Date;
};

export type DueDateAutoAssignResult = {
  tenantsScanned: number;
  dutiesScanned: number;
  created: number;
  /** Sync outbound no longer runs here — kept for API compatibility (always 0). */
  transmitted: number;
  handedOff: number;
  /** Enabled DispatchTarget rows queued for POST /api/jobs/dispatch-outbox. */
  queuedOutbound: number;
  skipped: number;
  errors: number;
  skipReasons: Record<string, number>;
  batches: number;
  /** True when more eligible duties remain (time budget or unfinished pages). */
  hasMore: boolean;
  timedOut: boolean;
};

function dueDateKey(dueAt: Date): string {
  return dueAt.toISOString().slice(0, 10);
}

function startOfTodayUtc(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

function bumpSkip(reasons: Record<string, number>, key: string) {
  reasons[key] = (reasons[key] ?? 0) + 1;
}

async function resolveClinicActor(tenantId: string): Promise<ClinicSessionUser | null> {
  const user =
    (await prisma.user.findFirst({
      where: { tenantId, active: true, accountKind: "clinic", role: "superadmin" },
      select: { id: true, name: true, role: true, tenantId: true },
    })) ??
    (await prisma.user.findFirst({
      where: { tenantId, active: true, accountKind: "clinic", role: "device_admin" },
      select: { id: true, name: true, role: true, tenantId: true },
    }));
  if (!user?.tenantId || !user.role) return null;
  return {
    id: user.id,
    name: user.name,
    accountKind: "clinic",
    role: user.role as ClinicSessionUser["role"],
    tenantId: user.tenantId,
  };
}

/**
 * Resolve default partner executor for a tenant:
 * 1. Tenant.defaultExecutorOrgId if active + allocatable external
 * 2. Else exactly one live external contracted executor
 * 3. Else null (ambiguous / missing)
 */
async function resolveDefaultExecutor(tenantId: string, preferredId: string | null) {
  const { contractedOrgIds, liveOrgIds } = await loadTenantContractOrgSets(prisma, tenantId);
  const rows = await prisma.executorOrg.findMany({
    where: { tenantId, active: true },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
  const allocatable = rows.filter((r) => isExecutorAllocatable(r, contractedOrgIds, liveOrgIds));
  const external = allocatable.filter((r) => r.kind === "external" && r.code !== "O-INT");

  if (preferredId) {
    const preferred = external.find((r) => r.id === preferredId);
    if (preferred) return preferred;
  }
  if (external.length === 1) return external[0];
  return null;
}

function systemCtx(tenantId: string, user: ClinicSessionUser, correlationId: string): TenantContext {
  const base = {
    tenantId,
    user,
    correlationId,
    permissions: ALL_PERMISSIONS,
  };
  return {
    ...base,
    actor: actorFromTenant(base),
  };
}

function eligibleDutyWhere(tenantId: string, horizonEnd: Date): Prisma.DeviceDutyWhereInput {
  return {
    tenantId,
    applicable: true,
    suspendedAt: null,
    dueAt: { not: null, lte: horizonEnd },
    serviceRequests: {
      none: { state: { in: [...BOARD_OPEN_STATES] } },
    },
  };
}

/**
 * OPS — auto-assign due / overdue duties to the clinic's default partner executor.
 *
 * Create + allocate + soft in-app hand-off here; enabled channels are queued to
 * DispatchOutbox for `POST /api/jobs/dispatch-outbox` (no sync mail/API in this job).
 *
 * Gated by Tenant.featureFlags.autoAssignDuties.
 * Horizon: dueAt <= today + autoAssignHorizonDays (default 7); overdue included.
 *
 * Chunked drain: pages of `pageSize` until empty or `timeBudgetMs` elapses.
 * When `hasMore` is true, scheduler should re-call until false (same-day backlog catch-up).
 */
export async function runDueDateAutoAssignJob(
  options: DueDateAutoAssignJobOptions = {},
): Promise<DueDateAutoAssignResult> {
  const now = options.now ?? new Date();
  const pageSize = Math.min(500, Math.max(10, options.pageSize ?? DEFAULT_PAGE_SIZE));
  const timeBudgetMs = Math.min(120_000, Math.max(5_000, options.timeBudgetMs ?? DEFAULT_TIME_BUDGET_MS));
  const deadline = Date.now() + timeBudgetMs;

  return runWithoutTenantAsync(async () => {
    const result: DueDateAutoAssignResult = {
      tenantsScanned: 0,
      dutiesScanned: 0,
      created: 0,
      transmitted: 0,
      handedOff: 0,
      queuedOutbound: 0,
      skipped: 0,
      errors: 0,
      skipReasons: {},
      batches: 0,
      hasMore: false,
      timedOut: false,
    };

    const tenants = await prisma.tenant.findMany({
      select: {
        id: true,
        name: true,
        featureFlags: true,
        defaultExecutorOrgId: true,
      },
    });

    for (const tenant of tenants) {
      if (Date.now() >= deadline) {
        result.timedOut = true;
        result.hasMore = true;
        break;
      }

      if (!isAutoAssignDutiesEnabled(tenant.featureFlags)) continue;
      result.tenantsScanned += 1;

      const horizonDays = autoAssignHorizonDays(tenant.featureFlags);
      const horizonEnd = startOfTodayUtc(now);
      horizonEnd.setUTCDate(horizonEnd.getUTCDate() + horizonDays);
      const dutyWhere = eligibleDutyWhere(tenant.id, horizonEnd);

      const actorUser = await resolveClinicActor(tenant.id);
      if (!actorUser) {
        bumpSkip(result.skipReasons, "no_clinic_actor");
        result.skipped += 1;
        logger.warn("due_date_auto_assign.skip_tenant", {
          tenantId: tenant.id,
          reason: "no_clinic_actor",
        });
        continue;
      }

      const executor = await resolveDefaultExecutor(tenant.id, tenant.defaultExecutorOrgId);
      if (!executor) {
        bumpSkip(result.skipReasons, "no_default_partner");
        result.skipped += 1;
        logger.warn("due_date_auto_assign.skip_tenant", {
          tenantId: tenant.id,
          reason: "no_default_partner",
          preferredId: tenant.defaultExecutorOrgId,
        });
        continue;
      }

      // Drain this tenant in pages until empty or time budget.
      for (;;) {
        if (Date.now() >= deadline) {
          result.timedOut = true;
          result.hasMore = true;
          break;
        }

        const duties = await prisma.deviceDuty.findMany({
          where: dutyWhere,
          include: {
            deviceInstance: {
              include: {
                model: { select: { tradeName: true, modelName: true } },
                area: { include: { site: true } },
              },
            },
          },
          take: pageSize,
          orderBy: { dueAt: "asc" },
        });

        if (duties.length === 0) break;
        result.batches += 1;

        for (const duty of duties) {
          if (Date.now() >= deadline) {
            result.timedOut = true;
            result.hasMore = true;
            break;
          }

          result.dutiesScanned += 1;
          if (!duty.dueAt) {
            bumpSkip(result.skipReasons, "no_due_at");
            result.skipped += 1;
            continue;
          }

          const instance = duty.deviceInstance;
          const site = instance.area?.site;
          if (!site) {
            bumpSkip(result.skipReasons, "no_site");
            result.skipped += 1;
            continue;
          }

          const correlationId = randomUUID();
          const ctx = systemCtx(tenant.id, actorUser, correlationId);
          const serviceType = serviceTypeForDuty(duty.inspectionTypeCode);
          const locationParts = [site.name, instance.area?.name, instance.room].filter(Boolean);
          const locationText = locationParts.join(", ") || site.name;
          const deliveryAddress = site.deliveryAddress?.trim() || site.address?.trim() || locationText;
          const title = duty.title ?? duty.dutyKey;
          const accessParts = [site.name, instance.area?.name, instance.room].filter(Boolean);
          const idempotencyKey = `auto-due-assign:${duty.id}:${dueDateKey(duty.dueAt)}`;

          try {
            const created = await serviceRequestService.create(
              {
                idempotencyKey,
                subjectType: "instance",
                subjectId: instance.id,
                serviceType,
                note: `Auto-assigned from due date: ${title}`,
                site: site.id,
                locationText,
                accessHint: accessParts.join(" · ") || undefined,
                deliveryAddress,
                raisedBy: actorUser.name,
                source: "due_date",
                dutyId: duty.id,
                deferDispatch: true,
              },
              ctx,
            );

            if (created.created) result.created += 1;

            const row = await prisma.serviceRequest.findUnique({ where: { id: created.request.id } });
            if (!row) {
              bumpSkip(result.skipReasons, "missing_after_create");
              result.skipped += 1;
              continue;
            }

            if (!created.created && row.transmittedAt) {
              bumpSkip(result.skipReasons, "already_transmitted");
              result.skipped += 1;
              continue;
            }

            await prisma.serviceRequest.update({
              where: { id: row.id },
              data: {
                reason: "faelligkeit",
                executorOrgId: executor.id,
                allocatedAt: row.allocatedAt ?? new Date(),
                allocatedBy: row.allocatedBy ?? "DeviceCare Auto-Assign",
                transmittedAt: new Date(),
                state: "handed_off" satisfies ServiceRequestState,
              },
            });

            const queued = await enqueueDispatchTargets({
              tenantId: tenant.id,
              serviceRequestId: row.id,
              executorOrgId: executor.id,
              correlationId,
            });
            result.queuedOutbound += queued;
            result.handedOff += 1;

            await prisma.statusEvent.create({
              data: {
                tenantId: tenant.id,
                serviceRequestId: row.id,
                state: "handed_off",
                source: "auto_assign",
                actor: "DeviceCare Auto-Assign",
                note:
                  queued > 0
                    ? `Auto-assigned to ${executor.name}; ${queued} channel(s) queued for outbox`
                    : `Auto-assigned in-app to ${executor.name} — no outbound channel`,
              },
            });

            if (created.created) {
              await recordAudit({
                actor: actorFromTenant(ctx),
                resource: "service_request",
                resourceId: row.id,
                action: "create",
                summary: `Auto-assigned due-date order ${created.request.reference}`,
                after: {
                  reference: created.request.reference,
                  dutyId: duty.id,
                  executorOrgId: executor.id,
                  state: "handed_off",
                  queuedOutbound: queued,
                },
              });
            }
          } catch (error) {
            result.errors += 1;
            logger.error("due_date_auto_assign.duty_failed", {
              tenantId: tenant.id,
              dutyId: duty.id,
              error: error instanceof Error ? error.message : String(error),
            });
          }
        }

        if (result.timedOut) break;
        if (duties.length < pageSize) break; // tenant drained
      }

      if (result.timedOut) break;

      // Race / concurrent creates: if eligible duties remain, ask scheduler to re-call.
      const remaining = await prisma.deviceDuty.count({ where: dutyWhere });
      if (remaining > 0) {
        result.hasMore = true;
        if (Date.now() >= deadline) {
          result.timedOut = true;
          break;
        }
      }
    }

    logger.info("due_date_auto_assign.finished", { ...result, pageSize, timeBudgetMs });
    return result;
  });
}
