import type { Prisma } from "@prisma/client";
import type { ConsoleClinicAutoAssignDTO } from "@/interfaces/console";
import type { PartnerContext } from "@/interfaces/session";
import type { PartnerAutoAssignSettingsParsed } from "@/schemas/console";
import {
  autoAssignHorizonDays,
  isAutoAssignDutiesEnabled,
} from "@/lib/features/autoAssignDuties";
import { actorFromPartnerOnTenant } from "@/lib/auth/actorContext";
import { requirePartnerPermission } from "@/lib/auth/tenantContext";
import { runWithoutTenantAsync } from "@/lib/auth/tenantStore";
import { conflict, forbidden, notFound, unprocessable } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { isLiveContract } from "@/services/access/partnerAccessService";
import { recordAudit } from "@/services/audit/auditService";
import { ensureExecutorForContract } from "@/services/contracts/executorSyncService";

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

async function loadContractForOrg(organisationId: string, contractId: string) {
  return prisma.serviceContract.findFirst({
    where: { id: contractId, organisationId },
    include: {
      tenant: {
        select: {
          id: true,
          featureFlags: true,
          defaultExecutorOrgId: true,
        },
      },
    },
  });
}

async function resolveOurExecutor(tenantId: string, organisationId: string) {
  return prisma.executorOrg.findFirst({
    where: { tenantId, organisationId, active: true },
    select: { id: true, name: true },
  });
}

export function buildAutoAssignSnapshot(input: {
  featureFlags: unknown;
  defaultExecutorOrgId: string | null;
  ourExecutorId: string | null;
  ownerExecutorName: string | null;
  terminated: boolean;
  live: boolean;
}): ConsoleClinicAutoAssignDTO {
  const enabled = isAutoAssignDutiesEnabled(input.featureFlags);
  const horizonDays = autoAssignHorizonDays(input.featureFlags);
  const defaultIsUs = Boolean(
    input.ourExecutorId && input.defaultExecutorOrgId === input.ourExecutorId,
  );
  const vacant = input.defaultExecutorOrgId == null;
  // Live partners may enable (claim). Disable/horizon while another owns is blocked in update.
  const canManage =
    !input.terminated && (input.live || defaultIsUs || vacant);

  return {
    enabled,
    horizonDays,
    defaultIsUs,
    canManage,
    ownerExecutorName:
      enabled && !defaultIsUs && !vacant ? input.ownerExecutorName : null,
  };
}

export const partnerAutoAssignSettingsService = {
  async get(ctx: PartnerContext, contractId: string): Promise<ConsoleClinicAutoAssignDTO> {
    requirePartnerPermission(ctx, "console:customers:view");
    return runWithoutTenantAsync(async () => {
      const row = await loadContractForOrg(ctx.organisationId, contractId);
      if (!row) throw notFound("Contract not found.");
      const now = new Date();
      const our = await resolveOurExecutor(row.tenantId, ctx.organisationId);
      let ownerName: string | null = null;
      if (
        row.tenant.defaultExecutorOrgId &&
        row.tenant.defaultExecutorOrgId !== our?.id
      ) {
        const owner = await prisma.executorOrg.findFirst({
          where: { id: row.tenant.defaultExecutorOrgId, tenantId: row.tenantId },
          select: { name: true },
        });
        ownerName = owner?.name ?? null;
      }
      return buildAutoAssignSnapshot({
        featureFlags: row.tenant.featureFlags,
        defaultExecutorOrgId: row.tenant.defaultExecutorOrgId,
        ourExecutorId: our?.id ?? null,
        ownerExecutorName: ownerName,
        terminated: row.terminatedAt != null,
        live: isLiveContract(row, now),
      });
    });
  },

  async update(
    ctx: PartnerContext,
    contractId: string,
    input: PartnerAutoAssignSettingsParsed,
  ): Promise<ConsoleClinicAutoAssignDTO> {
    requirePartnerPermission(ctx, "console:contracts:update");
    return runWithoutTenantAsync(async () => {
      const row = await loadContractForOrg(ctx.organisationId, contractId);
      if (!row) throw notFound("Contract not found.");
      if (row.terminatedAt) throw forbidden();

      const now = new Date();
      const live = isLiveContract(row, now);
      let our = await resolveOurExecutor(row.tenantId, ctx.organisationId);

      const enabledNow = isAutoAssignDutiesEnabled(row.tenant.featureFlags);
      const defaultId = row.tenant.defaultExecutorOrgId;
      const defaultIsUs = Boolean(our?.id && defaultId === our.id);
      const vacant = defaultId == null;
      const otherOwnsEnabled = enabledNow && !defaultIsUs && !vacant;

      const wantsEnable = input.enabled === true;
      const wantsDisable = input.enabled === false;
      const wantsHorizon = input.horizonDays !== undefined;

      if (wantsEnable && !live) {
        throw unprocessable("Contract must be live to enable auto-assign.", {
          field: "enabled",
        });
      }

      // Disable / horizon-only: blocked when another partner owns the default while on.
      if ((wantsDisable || (wantsHorizon && !wantsEnable)) && otherOwnsEnabled) {
        throw conflict("Auto-assign is managed by another partner for this clinic.", {
          code: "AUTO_ASSIGN_OWNED",
        });
      }
      if (wantsDisable && !defaultIsUs && !vacant) {
        throw conflict("Only the default partner can disable auto-assign.", {
          code: "AUTO_ASSIGN_OWNED",
        });
      }
      if (wantsHorizon && !wantsEnable && !defaultIsUs && !vacant && !enabledNow) {
        // Vacant or us already handled; if someone else is default but flag off, allow claim via enable only.
        throw conflict("Claim auto-assign by enabling it before changing the horizon.", {
          code: "AUTO_ASSIGN_OWNED",
        });
      }

      if (wantsEnable) {
        our = await ensureExecutorForContract(prisma, {
          tenantId: row.tenantId,
          organisationId: ctx.organisationId,
        });
      }

      let nextDefault = defaultId;
      if (wantsEnable && our) {
        nextDefault = our.id;
      }
      if (wantsDisable && our && defaultId === our.id) {
        nextDefault = null;
      }

      let horizon: number | undefined;
      if (wantsHorizon) {
        horizon = Math.min(90, Math.max(0, Math.floor(input.horizonDays!)));
      }

      const nextFlags = mergeFeatureFlags(row.tenant.featureFlags, {
        autoAssignDuties: input.enabled,
        autoAssignHorizonDays: horizon,
      });

      await prisma.tenant.update({
        where: { id: row.tenantId },
        data: {
          featureFlags: nextFlags as Prisma.InputJsonValue,
          defaultExecutorOrgId: nextDefault,
        },
      });

      await recordAudit({
        actor: actorFromPartnerOnTenant(ctx, row.tenantId, contractId),
        resource: "tenant",
        resourceId: row.tenantId,
        action: "update",
        summary: "Partner updated due-date auto-assign settings",
        after: {
          autoAssignDuties: nextFlags.autoAssignDuties === true,
          autoAssignHorizonDays: nextFlags.autoAssignHorizonDays ?? null,
          defaultExecutorOrgId: nextDefault,
          contractId,
        },
      });

      const refreshed = await prisma.tenant.findFirstOrThrow({
        where: { id: row.tenantId },
        select: { featureFlags: true, defaultExecutorOrgId: true },
      });
      const ourAfter =
        our ??
        (await resolveOurExecutor(row.tenantId, ctx.organisationId));

      let ownerName: string | null = null;
      if (
        refreshed.defaultExecutorOrgId &&
        refreshed.defaultExecutorOrgId !== ourAfter?.id
      ) {
        const owner = await prisma.executorOrg.findFirst({
          where: { id: refreshed.defaultExecutorOrgId, tenantId: row.tenantId },
          select: { name: true },
        });
        ownerName = owner?.name ?? null;
      }

      return buildAutoAssignSnapshot({
        featureFlags: refreshed.featureFlags,
        defaultExecutorOrgId: refreshed.defaultExecutorOrgId,
        ourExecutorId: ourAfter?.id ?? null,
        ownerExecutorName: ownerName,
        terminated: false,
        live: isLiveContract(row, now),
      });
    });
  },
};
