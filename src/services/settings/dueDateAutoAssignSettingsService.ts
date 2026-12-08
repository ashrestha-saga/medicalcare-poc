import type { Prisma } from "@prisma/client";
import type { TenantWorkContext } from "@/interfaces";
import {
  autoAssignHorizonDays,
  isAutoAssignDutiesEnabled,
} from "@/lib/features/autoAssignDuties";
import { notFound, unprocessable } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { actorFromContext } from "@/lib/auth/actorContext";
import { recordAudit } from "@/services/audit/auditService";
import {
  isExecutorAllocatable,
  loadTenantContractOrgSets,
} from "@/services/contracts/executorSyncService";
import { getCachedPermissions } from "@/services/roles/roleGrantsService";

export type DueDateAutoAssignExecutorOption = {
  id: string;
  code: string;
  name: string;
  kind: string;
};

export type DueDateAutoAssignSettingsDTO = {
  enabled: boolean;
  horizonDays: number;
  defaultExecutorOrgId: string | null;
  executors: DueDateAutoAssignExecutorOption[];
  canManage: boolean;
};

function mergeFeatureFlags(
  raw: unknown,
  patch: { autoAssignDuties?: boolean; autoAssignHorizonDays?: number },
): Record<string, unknown> {
  const base =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? { ...(raw as Record<string, unknown>) }
      : {};
  if (patch.autoAssignDuties !== undefined) {
    base.autoAssignDuties = patch.autoAssignDuties;
  }
  if (patch.autoAssignHorizonDays !== undefined) {
    base.autoAssignHorizonDays = patch.autoAssignHorizonDays;
  }
  return base;
}

export const dueDateAutoAssignSettingsService = {
  async get(ctx: TenantWorkContext): Promise<DueDateAutoAssignSettingsDTO> {
    const tenant = await prisma.tenant.findFirst({
      where: { id: ctx.tenantId },
      select: { featureFlags: true, defaultExecutorOrgId: true },
    });
    if (!tenant) throw notFound("Tenant");

    const { contractedOrgIds, liveOrgIds } = await loadTenantContractOrgSets(prisma, ctx.tenantId);
    const rows = await prisma.executorOrg.findMany({
      where: { tenantId: ctx.tenantId, active: true },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    });
    const executors = rows
      .filter((r) => isExecutorAllocatable(r, contractedOrgIds, liveOrgIds))
      .filter((r) => r.kind === "external" && r.code !== "O-INT")
      .map((r) => ({ id: r.id, code: r.code, name: r.name, kind: r.kind }));

    const granted =
      ctx.permissions ??
      (ctx.user.accountKind !== "partner" && ctx.user.role
        ? getCachedPermissions(ctx.user.role)
        : []);
    const canManage = granted.includes("settings:smtp");

    return {
      enabled: isAutoAssignDutiesEnabled(tenant.featureFlags),
      horizonDays: autoAssignHorizonDays(tenant.featureFlags),
      defaultExecutorOrgId: tenant.defaultExecutorOrgId,
      executors,
      canManage,
    };
  },

  async update(
    ctx: TenantWorkContext,
    input: {
      enabled?: boolean;
      horizonDays?: number;
      defaultExecutorOrgId?: string | null;
    },
  ): Promise<DueDateAutoAssignSettingsDTO> {
    const tenant = await prisma.tenant.findFirst({
      where: { id: ctx.tenantId },
      select: { id: true, featureFlags: true, defaultExecutorOrgId: true },
    });
    if (!tenant) throw notFound("Tenant");

    let nextDefault = tenant.defaultExecutorOrgId;
    if (input.defaultExecutorOrgId !== undefined) {
      if (input.defaultExecutorOrgId === null || input.defaultExecutorOrgId === "") {
        nextDefault = null;
      } else {
        const { contractedOrgIds, liveOrgIds } = await loadTenantContractOrgSets(
          prisma,
          ctx.tenantId,
        );
        const row = await prisma.executorOrg.findFirst({
          where: {
            id: input.defaultExecutorOrgId,
            tenantId: ctx.tenantId,
            active: true,
          },
        });
        if (!row || row.kind !== "external" || row.code === "O-INT") {
          throw unprocessable("Select an active external partner executor.", {
            field: "defaultExecutorOrgId",
          });
        }
        if (!isExecutorAllocatable(row, contractedOrgIds, liveOrgIds)) {
          throw unprocessable("That partner is not allocatable for this clinic.", {
            field: "defaultExecutorOrgId",
          });
        }
        nextDefault = row.id;
      }
    }

    let horizon: number | undefined;
    if (input.horizonDays !== undefined) {
      if (!Number.isFinite(input.horizonDays)) {
        throw unprocessable("Horizon days must be a number.", { field: "horizonDays" });
      }
      horizon = Math.min(90, Math.max(0, Math.floor(input.horizonDays)));
    }

    const nextFlags = mergeFeatureFlags(tenant.featureFlags, {
      autoAssignDuties: input.enabled,
      autoAssignHorizonDays: horizon,
    });

    await prisma.tenant.update({
      where: { id: ctx.tenantId },
      data: {
        featureFlags: nextFlags as Prisma.InputJsonValue,
        defaultExecutorOrgId: nextDefault,
      },
    });

    await recordAudit({
      actor: actorFromContext(ctx),
      resource: "tenant",
      resourceId: ctx.tenantId,
      action: "update",
      summary: "Updated due-date auto-assign settings",
      after: {
        autoAssignDuties: nextFlags.autoAssignDuties === true,
        autoAssignHorizonDays: nextFlags.autoAssignHorizonDays ?? null,
        defaultExecutorOrgId: nextDefault,
      },
    });

    return this.get(ctx);
  },
};
