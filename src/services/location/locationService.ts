import type { SiteDTO, SiteMpsbDTO, TenantWorkContext } from "@/interfaces";
import { actorFromContext } from "@/lib/auth/actorContext";
import { requirePermission } from "@/lib/auth/tenantContext";
import { changedFields, recordAudit } from "@/services/audit/auditService";
import { conflict, notFound, unprocessable } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { MPSB_HEADCOUNT_THRESHOLD } from "@/constants/mpsb";
import type { CreateSiteInput, SiteMpsbUpdateInput, UpdateSiteInput } from "@/schemas/site";
import { toSiteDTO } from "@/services/shared/mappers";
import type { Prisma } from "@prisma/client";

export { MPSB_HEADCOUNT_THRESHOLD };

const siteInclude = {
  areas: {
    orderBy: { name: "asc" as const },
    include: { _count: { select: { instances: true } } },
  },
} satisfies Prisma.SiteInclude;

/** Site row + areas; fields include migration columns code / deliveryAddress. */
type SiteListRow = {
  id: string;
  name: string;
  code: string | null;
  address: string | null;
  deliveryAddress: string | null;
  stateCode: string | null;
  areas: { id: string; name: string; _count?: { instances: number } }[];
};

type MpsbStatus = NonNullable<SiteDTO["mpsbStatus"]>;

function resolveMpsbStatus(published: boolean, headcount: number | null): MpsbStatus {
  if (published) return "appointed";
  if (headcount != null && headcount > MPSB_HEADCOUNT_THRESHOLD) return "crucial";
  return "missing";
}

function mapSite(
  row: SiteListRow,
  extra?: {
    mpsbStatus?: MpsbStatus;
    headcount?: number | null;
    mpsb?: SiteMpsbDTO | null;
  },
): SiteDTO {
  return toSiteDTO({
    ...row,
    ...(extra?.mpsbStatus ? { mpsbStatus: extra.mpsbStatus } : {}),
    ...(extra && "headcount" in extra ? { headcount: extra.headcount ?? null } : {}),
    ...(extra && "mpsb" in extra ? { mpsb: extra.mpsb ?? null } : {}),
  });
}

function todayUtc(asOf = new Date()): Date {
  return new Date(Date.UTC(asOf.getUTCFullYear(), asOf.getUTCMonth(), asOf.getUTCDate()));
}

function toIsoDate(d: Date | null | undefined): string | null {
  if (!d) return null;
  return d.toISOString().slice(0, 10);
}

function parseIsoDate(value: string | null | undefined, field: string): Date | null {
  if (!value) return null;
  const d = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime())) {
    throw unprocessable(`Invalid date for ${field}.`, { field });
  }
  return d;
}

/** Appointed = current appointment with publishedAt set (matches commissioning). */
async function publishedMpsbSiteIds(tenantId: string, asOf = new Date()): Promise<Set<string>> {
  const today = todayUtc(asOf);
  const rows = await prisma.safetyOfficerAppointment.findMany({
    where: {
      tenantId,
      publishedAt: { not: null },
      appointedFrom: { lte: today },
      OR: [{ appointedTo: null }, { appointedTo: { gte: today } }],
    },
    select: { siteId: true },
  });
  return new Set(rows.map((r) => r.siteId));
}

async function currentHeadcountsBySite(
  tenantId: string,
  siteIds: string[],
): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  if (!siteIds.length) return map;
  const today = todayUtc();
  const rows = await prisma.siteHeadcount.findMany({
    where: {
      tenantId,
      siteId: { in: siteIds },
      OR: [{ validTo: null }, { validTo: { gte: today } }],
    },
    orderBy: { validFrom: "desc" },
    select: { siteId: true, headcount: true },
  });
  for (const row of rows) {
    if (!map.has(row.siteId)) map.set(row.siteId, row.headcount);
  }
  return map;
}

async function withMpsbStatus(rows: SiteListRow[], tenantId: string): Promise<SiteDTO[]> {
  const covered = await publishedMpsbSiteIds(tenantId);
  const headBySite = await currentHeadcountsBySite(
    tenantId,
    rows.map((r) => r.id),
  );
  return rows.map((row) => {
    const headcount = headBySite.get(row.id) ?? null;
    return mapSite(row, {
      headcount,
      mpsbStatus: resolveMpsbStatus(covered.has(row.id), headcount),
    });
  });
}

async function assertUniqueCode(tenantId: string, code: string | null, excludeId?: string) {
  if (!code) return;
  const where = {
    tenantId,
    code,
    ...(excludeId ? { id: { not: excludeId } } : {}),
  } as Prisma.SiteWhereInput;
  const existing = await prisma.site.findFirst({
    where,
    select: { id: true },
  });
  if (existing) throw conflict("A location with this identifier already exists.");
}

async function syncAreas(siteId: string, tenantId: string, areaNames: string[]) {
  const desired = [...new Set(areaNames.map((n) => n.trim()).filter(Boolean))];
  const existing = await prisma.area.findMany({
    where: { siteId },
    include: { _count: { select: { instances: true } } },
  });

  const keepIds = new Set<string>();
  for (const name of desired) {
    const hit = existing.find((a) => a.name.toLowerCase() === name.toLowerCase());
    if (hit) {
      keepIds.add(hit.id);
      if (hit.name !== name) {
        await prisma.area.update({ where: { id: hit.id }, data: { name } });
      }
    } else {
      const created = await prisma.area.create({ data: { siteId, tenantId, name } });
      keepIds.add(created.id);
    }
  }

  for (const area of existing) {
    if (keepIds.has(area.id)) continue;
    if (area._count.instances > 0) {
      throw unprocessable(
        `Cannot remove area "${area.name}" — ${area._count.instances} device(s) are still assigned.`,
      );
    }
    await prisma.area.delete({ where: { id: area.id } });
  }
}

async function loadMpsbExtras(
  siteId: string,
  tenantId: string,
): Promise<{ headcount: number | null; mpsb: SiteMpsbDTO | null; mpsbStatus: MpsbStatus }> {
  const today = todayUtc();
  const [head, appt] = await Promise.all([
    prisma.siteHeadcount.findFirst({
      where: {
        siteId,
        tenantId,
        OR: [{ validTo: null }, { validTo: { gte: today } }],
      },
      orderBy: { validFrom: "desc" },
    }),
    prisma.safetyOfficerAppointment.findFirst({
      where: {
        siteId,
        tenantId,
        appointedFrom: { lte: today },
        OR: [{ appointedTo: null }, { appointedTo: { gte: today } }],
      },
      orderBy: { appointedFrom: "desc" },
    }),
  ]);

  const mpsb: SiteMpsbDTO | null = appt
    ? {
        id: appt.id,
        personName: appt.personName,
        functionalEmail: appt.functionalEmail,
        appointedFrom: toIsoDate(appt.appointedFrom),
        appointedTo: toIsoDate(appt.appointedTo),
        publishedAt: toIsoDate(appt.publishedAt),
        documentRef: appt.documentRef,
      }
    : null;

  const headcount = head?.headcount ?? null;
  return {
    headcount,
    mpsb,
    mpsbStatus: resolveMpsbStatus(Boolean(appt?.publishedAt), headcount),
  };
}

async function applyMpsbUpdate(
  ctx: TenantWorkContext,
  siteId: string,
  input: SiteMpsbUpdateInput,
): Promise<void> {
  const today = todayUtc();

  if (input.headcount !== undefined) {
    if (input.headcount === null) {
      await prisma.siteHeadcount.updateMany({
        where: {
          siteId,
          tenantId: ctx.tenantId,
          OR: [{ validTo: null }, { validTo: { gte: today } }],
        },
        data: { validTo: today },
      });
    } else {
      const current = await prisma.siteHeadcount.findFirst({
        where: {
          siteId,
          tenantId: ctx.tenantId,
          OR: [{ validTo: null }, { validTo: { gte: today } }],
        },
        orderBy: { validFrom: "desc" },
      });
      if (current && current.headcount === input.headcount) {
        // unchanged
      } else {
        if (current) {
          await prisma.siteHeadcount.update({
            where: { id: current.id },
            data: { validTo: today },
          });
        }
        await prisma.siteHeadcount.create({
          data: {
            tenantId: ctx.tenantId,
            siteId,
            validFrom: today,
            headcount: input.headcount,
            recordedBy: ctx.user.name,
          },
        });
      }
    }
  }

  const wantsOfficer =
    input.personName !== undefined ||
    input.functionalEmail !== undefined ||
    input.appointedFrom !== undefined ||
    input.appointedTo !== undefined ||
    input.documentRef !== undefined ||
    input.publish === true;

  if (!wantsOfficer) return;

  const existing = await prisma.safetyOfficerAppointment.findFirst({
    where: {
      siteId,
      tenantId: ctx.tenantId,
      appointedFrom: { lte: today },
      OR: [{ appointedTo: null }, { appointedTo: { gte: today } }],
    },
    orderBy: { appointedFrom: "desc" },
  });

  const personName =
    input.personName !== undefined ? input.personName : (existing?.personName ?? null);
  if (input.publish && !personName) {
    throw unprocessable("Name the safety officer before publishing.", { field: "personName" });
  }
  if (!personName && !existing) {
    // Nothing to create
    return;
  }
  if (!personName && existing) {
    throw unprocessable("Safety officer name is required.", { field: "personName" });
  }

  const appointedFrom =
    parseIsoDate(
      input.appointedFrom !== undefined
        ? input.appointedFrom
        : toIsoDate(existing?.appointedFrom) ?? toIsoDate(today),
      "appointedFrom",
    ) ?? today;
  const appointedTo =
    input.appointedTo !== undefined
      ? parseIsoDate(input.appointedTo, "appointedTo")
      : existing?.appointedTo ?? null;

  const functionalEmail =
    input.functionalEmail !== undefined
      ? input.functionalEmail
      : (existing?.functionalEmail ?? null);
  const documentRef =
    input.documentRef !== undefined ? input.documentRef : (existing?.documentRef ?? null);

  let publishedAt = existing?.publishedAt ?? null;
  if (input.publish) {
    publishedAt = today;
  }

  if (existing) {
    await prisma.safetyOfficerAppointment.update({
      where: { id: existing.id },
      data: {
        personName: personName!,
        functionalEmail,
        appointedFrom,
        appointedTo,
        documentRef,
        publishedAt,
      },
    });
  } else {
    await prisma.safetyOfficerAppointment.create({
      data: {
        tenantId: ctx.tenantId,
        siteId,
        personName: personName!,
        functionalEmail,
        appointedFrom,
        appointedTo,
        documentRef,
        publishedAt,
      },
    });
  }
}

async function loadSite(id: string, tenantId: string): Promise<SiteDTO> {
  const row = await prisma.site.findFirst({
    where: { id, tenantId },
    include: siteInclude,
  });
  if (!row) throw notFound("Location not found.");
  const extras = await loadMpsbExtras(id, tenantId);
  return mapSite(row as unknown as SiteListRow, extras);
}

/** FA-500..502 — sites/areas for location forms; admin CRUD behind locations:*. */
export const locationService = {
  async listSites(tenantId: string): Promise<SiteDTO[]> {
    const rows = await prisma.site.findMany({
      where: { tenantId },
      include: siteInclude,
      orderBy: { name: "asc" },
    });
    // Always enrich with headcount-aware MPSB status (appointed / crucial / missing).
    return withMpsbStatus(rows as unknown as SiteListRow[], tenantId);
  },

  async list(
    ctx: TenantWorkContext,
    opts: { q?: string; mpsb?: "missing" | "crucial" | "appointed" } | string = {},
  ): Promise<SiteDTO[]> {
    requirePermission(ctx, "locations:view");
    const query = typeof opts === "string" ? { q: opts } : opts;
    const needle = query.q?.trim().toLowerCase();
    const where = {
      tenantId: ctx.tenantId,
      ...(needle
        ? {
            OR: [
              { name: { contains: needle } },
              { code: { contains: needle } },
              { address: { contains: needle } },
              { deliveryAddress: { contains: needle } },
            ],
          }
        : {}),
    } as Prisma.SiteWhereInput;
    const rows = await prisma.site.findMany({
      where,
      include: siteInclude,
      orderBy: { name: "asc" },
    });
    let sites = await withMpsbStatus(rows as unknown as SiteListRow[], ctx.tenantId);
    if (query.mpsb === "appointed") {
      sites = sites.filter((s) => s.mpsbStatus === "appointed");
    } else if (query.mpsb === "crucial") {
      sites = sites.filter((s) => s.mpsbStatus === "crucial");
    } else if (query.mpsb === "missing") {
      // Original “Without MPSB”: anything not published (missing + crucial).
      sites = sites.filter((s) => s.mpsbStatus === "missing" || s.mpsbStatus === "crucial");
    }
    return sites;
  },

  async get(ctx: TenantWorkContext, siteId: string): Promise<SiteDTO> {
    requirePermission(ctx, "locations:view");
    return loadSite(siteId, ctx.tenantId);
  },

  async create(ctx: TenantWorkContext, input: CreateSiteInput): Promise<SiteDTO> {
    requirePermission(ctx, "locations:create");
    await assertUniqueCode(ctx.tenantId, input.code);
    const data = {
      tenantId: ctx.tenantId,
      name: input.name.trim(),
      code: input.code,
      address: input.address,
      deliveryAddress: input.deliveryAddress,
      stateCode: input.stateCode,
    } as Prisma.SiteUncheckedCreateInput;
    const row = await prisma.site.create({ data });
    if (input.areaNames?.length) {
      await syncAreas(row.id, ctx.tenantId, input.areaNames);
    }
    await recordAudit({
      actor: actorFromContext(ctx),
      resource: "site",
      resourceId: row.id,
      action: "create",
      summary: `Created location ${input.name.trim()}`,
      after: { name: input.name.trim(), code: input.code, areaNames: input.areaNames ?? [] },
    });
    return loadSite(row.id, ctx.tenantId);
  },

  async update(ctx: TenantWorkContext, siteId: string, input: UpdateSiteInput): Promise<SiteDTO> {
    requirePermission(ctx, "locations:update");
    const existing = await prisma.site.findFirst({
      where: { id: siteId, tenantId: ctx.tenantId },
      include: { areas: { select: { name: true } } },
    });
    if (!existing) throw notFound("Location not found.");

    await assertUniqueCode(ctx.tenantId, input.code, siteId);
    const data = {
      name: input.name.trim(),
      code: input.code,
      address: input.address,
      deliveryAddress: input.deliveryAddress,
      stateCode: input.stateCode,
    } as Prisma.SiteUncheckedUpdateInput;
    await prisma.site.update({
      where: { id: siteId },
      data,
    });
    await syncAreas(siteId, ctx.tenantId, input.areaNames ?? []);

    if (input.mpsb) {
      await applyMpsbUpdate(ctx, siteId, input.mpsb);
    }

    const diff = changedFields(
      {
        name: existing.name,
        code: existing.code,
        address: existing.address,
        deliveryAddress: existing.deliveryAddress,
        stateCode: existing.stateCode,
        areaNames: existing.areas.map((a) => a.name),
      },
      {
        name: input.name.trim(),
        code: input.code,
        address: input.address,
        deliveryAddress: input.deliveryAddress,
        stateCode: input.stateCode,
        areaNames: input.areaNames ?? [],
      },
    );
    await recordAudit({
      actor: actorFromContext(ctx),
      resource: "site",
      resourceId: siteId,
      action: "update",
      summary: input.mpsb?.publish
        ? `Updated location ${input.name.trim()} (MPSB published)`
        : `Updated location ${input.name.trim()}`,
      before: diff?.before,
      after: {
        ...(diff?.after ?? {}),
        ...(input.mpsb
          ? {
              headcount: input.mpsb.headcount ?? undefined,
              mpsbPerson: input.mpsb.personName ?? undefined,
              mpsbPublished: input.mpsb.publish === true,
            }
          : {}),
      },
    });
    return loadSite(siteId, ctx.tenantId);
  },

  async remove(ctx: TenantWorkContext, siteId: string): Promise<void> {
    requirePermission(ctx, "locations:delete");
    const row = await prisma.site.findFirst({
      where: { id: siteId, tenantId: ctx.tenantId },
      include: {
        areas: { include: { _count: { select: { instances: true } } } },
      },
    });
    if (!row) throw notFound("Location not found.");

    const devices = row.areas.reduce((sum, a) => sum + a._count.instances, 0);
    if (devices > 0) {
      throw unprocessable(`Cannot delete location — ${devices} device(s) are still assigned.`);
    }

    await prisma.safetyOfficerAppointment.deleteMany({ where: { siteId, tenantId: ctx.tenantId } });
    await prisma.siteHeadcount.deleteMany({ where: { siteId, tenantId: ctx.tenantId } });
    await prisma.area.deleteMany({ where: { siteId } });
    await prisma.site.delete({ where: { id: siteId } });
    await recordAudit({
      actor: actorFromContext(ctx),
      resource: "site",
      resourceId: siteId,
      action: "delete",
      summary: `Deleted location ${row.name}`,
      before: { name: row.name, code: row.code, areaNames: row.areas.map((a) => a.name) },
    });
  },
};
