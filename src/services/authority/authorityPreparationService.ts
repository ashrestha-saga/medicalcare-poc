import type { TenantWorkContext } from "@/interfaces";
import {
  ALL_PREPARATION_GAPS,
  PREPARATION_GAPS,
  UNMAPPED_PREPARATION_GAPS,
  assignGapsToItems,
  type PreparationGapCode,
  type PreparationGapDef,
} from "@/constants/authorityPreparationGaps";
import { isDossierSectionKey } from "@/constants/authorityDossier";
import { requirePermission } from "@/lib/auth/tenantContext";
import { actorFromContext } from "@/lib/auth/actorContext";
import { recordedByAttribution } from "@/lib/auth/attribution";
import { badRequest, notFound } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/services/audit/auditService";
import { createAttachmentFromDataUrl } from "@/services/storage/attachmentBlobService";
import type { SetReadinessInput } from "@/schemas/k10";

export type PrepItemState = "ready" | "gap" | "external";

export type PreparationItemGapDTO = {
  code: PreparationGapCode;
  count: number;
  target: string;
  label: string;
};

export type PreparationItemDTO = {
  itemId: string;
  position: number;
  label: string;
  legalBasis: string | null;
  mapsToSection: string | null;
  covered: boolean;
  state: PrepItemState;
  gapCount: number;
  gapTarget: string | null;
  /** Individual open works for this item (badge total = sum of counts). */
  gaps: PreparationItemGapDTO[];
  readiness: {
    externalReady: boolean;
    documentRef: string | null;
    documentBlobId: string | null;
    documentFileName: string | null;
    checkedBy: string | null;
    checkedAt: string | null;
  } | null;
};

export type UnmappedGapDTO = {
  code: PreparationGapCode;
  count: number;
  target: string;
  label: string;
};

export type PreparationListDTO = {
  checklistCode: string;
  checklistLabel: string;
  items: PreparationItemDTO[];
  unmapped: UnmappedGapDTO[];
  progress: { ready: number; gap: number; external: number; total: number };
};

export type AuthorityOverviewDTO = {
  items: number;
  ready: number;
  gap: number;
  external: number;
  findingsOpen: number;
  findingsRemediated: number;
  otherLists: { checklistCode: string; authorityName: string; open: number }[];
};

const GAP_LABELS: Record<PreparationGapCode, string> = {
  draft_devices: "Devices still in draft",
  open_daily_equipment: "Equipment daily checks still open today",
  open_daily_water: "Water / chemistry daily checks still open today",
  open_daily_sterile: "Sterile storage daily checks still open today",
  unreleased_batches: "Batches without a release decision",
  unassessed_incidents: "Incidents without seriousness assessment",
  unreported_incidents: "Reportable incidents not yet reported",
  missing_constancy_cadence: "Constancy objects without a determined takt",
  field_safety_unmatched: "Recall Abgleich open",
  open_clarifications: "Open clarifications still unresolved",
  missing_duty_overlap: "STK/DGUV overlap without a DGUV Festlegung",
};

async function gapCounts(
  ctx: TenantWorkContext,
  siteId?: string | null,
): Promise<Record<PreparationGapCode, number>> {
  const { listBegehGaps } = await import("@/services/authority/begehPrepService");
  // Same predicates and hrefs as PREPARATION_GAPS targets.
  const live = await listBegehGaps(ctx, siteId);
  const byHref = new Map(live.map((g) => [g.href, g.count] as const));
  const out = {} as Record<PreparationGapCode, number>;
  for (const def of ALL_PREPARATION_GAPS) {
    out[def.code] = byHref.get(def.target) ?? 0;
  }
  return out;
}

function gapsForDefs(
  defs: PreparationGapDef[],
  counts: Record<PreparationGapCode, number>,
): PreparationItemGapDTO[] {
  const gaps: PreparationItemGapDTO[] = [];
  for (const d of defs) {
    const n = counts[d.code] ?? 0;
    if (n > 0) {
      gaps.push({ code: d.code, count: n, target: d.target, label: GAP_LABELS[d.code] });
    }
  }
  return gaps;
}

/** R6 — derived readiness state for one checklist. */
export const authorityPreparationService = {
  async overview(
    ctx: TenantWorkContext,
    listCode: string,
    siteId?: string | null,
  ): Promise<AuthorityOverviewDTO> {
    requirePermission(ctx, "authority:view");
    const prep = await this.preparation(ctx, listCode, siteId);
    const checklist = await prisma.refAuthorityChecklist.findUnique({
      where: { code: listCode },
      select: { code: true, authorityKind: true, label: true },
    });
    if (!checklist) throw notFound("Checklist not found");

    /** Match explicit checklistCode, or legacy rows with null code but same authorityKind. */
    const matchesList = {
      OR: [
        { checklistCode: listCode },
        { checklistCode: null, authorityKind: checklist.authorityKind },
      ],
      ...(siteId ? { siteId } : {}),
    };

    const [findingsOpen, findingsRemediated, otherFindings] = await Promise.all([
      prisma.authorityFinding.count({
        where: { status: "open", inspection: matchesList },
      }),
      prisma.authorityFinding.count({
        where: { status: "remediated", inspection: matchesList },
      }),
      prisma.authorityFinding.findMany({
        where: {
          status: { in: ["open", "remediated"] },
          NOT: { inspection: matchesList },
        },
        select: {
          status: true,
          inspection: {
            select: { checklistCode: true, authorityName: true, authorityKind: true },
          },
        },
      }),
    ]);

    const byList = new Map<string, { checklistCode: string; authorityName: string; open: number }>();
    for (const row of otherFindings) {
      const code = row.inspection.checklistCode ?? `kind:${row.inspection.authorityKind}`;
      const cur = byList.get(code) ?? {
        checklistCode: row.inspection.checklistCode ?? code,
        authorityName: row.inspection.authorityName,
        open: 0,
      };
      if (row.status === "open") cur.open += 1;
      byList.set(code, cur);
    }

    return {
      items: prep.progress.total,
      ready: prep.progress.ready,
      gap: prep.progress.gap,
      external: prep.progress.external,
      findingsOpen,
      findingsRemediated,
      otherLists: [...byList.values()].filter((x) => x.open > 0),
    };
  },

  async preparation(
    ctx: TenantWorkContext,
    listCode: string,
    siteId?: string | null,
  ): Promise<PreparationListDTO> {
    requirePermission(ctx, "authority:view");
    const checklist = await prisma.refAuthorityChecklist.findUnique({
      where: { code: listCode },
      include: { items: { orderBy: { position: "asc" } } },
    });
    if (!checklist) throw notFound("Checklist not found");

    const [counts, readinessRows] = await Promise.all([
      gapCounts(ctx, siteId),
      prisma.checklistItemReadiness.findMany({
        where: {
          tenantId: ctx.tenantId,
          itemId: { in: checklist.items.map((i) => i.id) },
        },
      }),
    ]);
    const readinessByItem = new Map(readinessRows.map((r) => [r.itemId, r]));
    const ownedGaps = assignGapsToItems(listCode, checklist.items);

    const items: PreparationItemDTO[] = checklist.items.map((i) => {
      const readiness = readinessByItem.get(i.id) ?? null;
      if (!i.covered) {
        const externalReady = Boolean(readiness?.externalReady && readiness.documentBlobId);
        return {
          itemId: i.id,
          position: i.position,
          label: i.label,
          legalBasis: i.legalBasis,
          mapsToSection: i.mapsToSection,
          covered: false,
          state: externalReady ? ("ready" as const) : ("external" as const),
          gapCount: 0,
          gapTarget: null,
          gaps: [],
          readiness: readiness
            ? {
                externalReady: readiness.externalReady,
                documentRef: readiness.documentRef,
                documentBlobId: readiness.documentBlobId,
                documentFileName: readiness.documentFileName,
                checkedBy: readiness.checkedBy,
                checkedAt: readiness.checkedAt.toISOString(),
              }
            : {
                externalReady: false,
                documentRef: null,
                documentBlobId: null,
                documentFileName: null,
                checkedBy: null,
                checkedAt: null,
              },
        };
      }
      const gaps = gapsForDefs(ownedGaps.get(i.id) ?? [], counts);
      const count = gaps.reduce((sum, g) => sum + g.count, 0);
      return {
        itemId: i.id,
        position: i.position,
        label: i.label,
        legalBasis: i.legalBasis,
        mapsToSection: i.mapsToSection,
        covered: true,
        state: count > 0 ? ("gap" as const) : ("ready" as const),
        gapCount: count,
        gapTarget: gaps[0]?.target ?? null,
        gaps,
        readiness: null,
      };
    });

    const unmapped: UnmappedGapDTO[] = [];
    for (const def of UNMAPPED_PREPARATION_GAPS) {
      const n = counts[def.code] ?? 0;
      if (n > 0) {
        unmapped.push({
          code: def.code,
          count: n,
          target: def.target,
          label: GAP_LABELS[def.code],
        });
      }
    }

    // Progress: ready = ready state (incl. external ticked); external = unticked only; gap = gap
    let ready = 0;
    let gap = 0;
    let external = 0;
    for (const it of items) {
      if (it.state === "ready") ready += 1;
      else if (it.state === "gap") gap += 1;
      else external += 1;
    }

    return {
      checklistCode: checklist.code,
      checklistLabel: checklist.label,
      items,
      unmapped,
      progress: { ready, gap, external, total: items.length },
    };
  },

  async setReadiness(
    ctx: TenantWorkContext,
    itemId: string,
    input: SetReadinessInput,
  ) {
    requirePermission(ctx, "authority:manage");
    const item = await prisma.refAuthorityChecklistItem.findUnique({ where: { id: itemId } });
    if (!item) throw notFound("Checklist item not found");
    if (item.covered) throw badRequest("Readiness tick only applies to uncovered items");
    if (item.mapsToSection && !isDossierSectionKey(item.mapsToSection)) {
      throw badRequest("Item mapsToSection is outside the dossier catalogue");
    }

    const existing = await prisma.checklistItemReadiness.findUnique({
      where: { tenantId_itemId: { tenantId: ctx.tenantId, itemId } },
    });
    const keepsDocument = !input.removeDocument && !input.documentDataUrl;
    if (input.externalReady && !input.documentDataUrl && !(keepsDocument && existing?.documentBlobId)) {
      throw badRequest("Upload the document before marking the item as laid out");
    }

    const documentRef =
      input.documentRef === undefined
        ? (existing?.documentRef ?? null)
        : input.documentRef?.trim() || null;
    const attr = recordedByAttribution(ctx);

    const { row, documentFileName } = await prisma.$transaction(async (tx) => {
      let documentBlobId = keepsDocument ? (existing?.documentBlobId ?? null) : null;
      let documentFileName = keepsDocument ? (existing?.documentFileName ?? null) : null;
      if (input.documentDataUrl) {
        const blob = await createAttachmentFromDataUrl(tx, {
          tenantId: ctx.tenantId,
          kind: "readiness_document",
          dataUrl: input.documentDataUrl,
        });
        documentBlobId = blob.id;
        documentFileName = input.documentFileName?.trim().slice(0, 191) || null;
      }
      const data = {
        externalReady: input.externalReady,
        documentRef,
        documentBlobId,
        documentFileName,
        checkedBy: attr.recordedBy,
        checkedByUserId: attr.recordedByUserId,
      };
      const row = await tx.checklistItemReadiness.upsert({
        where: { tenantId_itemId: { tenantId: ctx.tenantId, itemId } },
        create: { tenantId: ctx.tenantId, itemId, ...data },
        update: { ...data, checkedAt: new Date() },
      });
      return { row, documentFileName };
    });
    const summary = [
      input.externalReady ? "Marked bereitgelegt" : "Cleared bereitgelegt",
      input.documentDataUrl ? `document uploaded (${documentFileName ?? "file"})` : null,
      input.removeDocument ? "document removed" : null,
    ]
      .filter(Boolean)
      .join("; ");
    await recordAudit({
      actor: actorFromContext(ctx),
      resource: "ChecklistItemReadiness",
      resourceId: row.id,
      action: "readiness.set",
      summary,
    });
    return row;
  },
};

/** Snapshot of mapped gap defs for session close summaries. */
export function listGapDefsForSections(sectionKeys: string[]): PreparationGapDef[] {
  const out: PreparationGapDef[] = [];
  for (const key of sectionKeys) {
    for (const d of PREPARATION_GAPS[key] ?? []) out.push(d);
  }
  return out;
}
