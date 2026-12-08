import type {
  Area,
  DeviceInstance,
  DeviceModel,
  DeviceModelClassification,
  DispatchRecord,
  DispatchTarget,
  OrderItem,
  OrderRequest,
  ServiceRequest,
  Site,
  StatusEvent,
} from "@prisma/client";
import type {
  CapturedArticleDTO,
  ClassificationSubmissionDTO,
  DeviceInstanceDTO,
  DeviceModelDTO,
  DispatchTargetDTO,
  OrderRequestDTO,
  ServiceRequestDTO,
  SiteDTO,
} from "@/interfaces";
import type { CapturedArticle } from "@prisma/client";
import { inspectionTagsFromFlags } from "@/lib/inspectionTags";
import { parseJson } from "@/lib/json";
import { deriveMaintenanceStatus } from "@/lib/maintenance/schedule";
import { retentionStatus } from "@/services/inventory/retention";
import { isReprocessingEquipmentDevice } from "@/services/registration/reprocessingLinkService";

export { inspectionTagsFromFlags };

/** Prisma rows → DTOs. Raw external shapes never pass through here (Section 8). */

export function toDeviceModelDTO(
  row: DeviceModel & {
    maintenanceCycleMonths?: number | null;
    classifications?: DeviceModelClassification[];
  },
): DeviceModelDTO {
  const openCls =
    row.classifications?.find((c) => c.validTo == null) ?? row.classifications?.[0] ?? null;
  const flags = classificationFlagsFromModel(openCls);
  return {
    id: row.id,
    basicUdiDi: row.basicUdiDi,
    udiDi: row.udiDi,
    gtins: parseJson<string[]>(row.gtins, []),
    manufacturer: row.manufacturer,
    manufacturerSrn: row.manufacturerSrn,
    tradeName: row.tradeName,
    modelName: row.modelName,
    riskClass: row.riskClass,
    emdnCode: row.emdnCode,
    gmdnCode: row.gmdnCode,
    source: row.source as DeviceModelDTO["source"],
    sourceFetchedAt: row.sourceFetchedAt?.toISOString() ?? null,
    version: row.version,
    state: row.state as DeviceModelDTO["state"],
    maintenanceCycleMonths: row.maintenanceCycleMonths ?? null,
    classification: flags
      ? {
          annex1: flags.annex1,
          annex2: flags.annex2,
          softwareClass: flags.softwareClass,
          radiation: flags.radiation,
        }
      : null,
  };
}

export function classificationFlagsFromModel(
  c: DeviceModelClassification | null | undefined,
): {
  annex1: boolean | null;
  annex2: boolean | null;
  softwareClass: string | null;
  radiation: boolean | null;
  confirmedBy: string | null;
  confirmedAt: string | null;
} | null {
  if (!c) return null;
  const annex2Asserted = Boolean(c.evidenceText?.includes("annex2-asserted"));
  return {
    annex1: c.stk,
    annex2: c.mtkItemId != null || annex2Asserted,
    softwareClass: c.softwareClass,
    radiation: c.radiation,
    confirmedBy: c.confirmedBy,
    confirmedAt: c.confirmedAt?.toISOString() ?? null,
  };
}

/** Instance row + includes. */
export type DeviceInstanceWithRelations = DeviceInstance & {
  model:
    | (DeviceModel & {
        maintenanceCycleMonths?: number | null;
        classifications?: DeviceModelClassification[];
      })
    | null;
  area: (Area & { site: Site }) | null;
  responsibleUser?: { id: string; name: string; email?: string | null } | null;
  responsibleUserId?: string | null;
  maintenanceCycleMonths?: number | null;
  maintenanceAnchorAt?: Date | null;
  lastMaintainedAt?: Date | null;
  nextMaintenanceDueAt?: Date | null;
  source?: string | null;
  importHint?: string | null;
  importJobId?: string | null;
  importJob?: { id: string; fileName: string; createdAt?: Date } | null;
  replacedBy?: {
    id: string;
    inventoryNumber: string;
    loanerLender: string | null;
    operationalState: string;
  } | null;
  replacementFor?: Array<{
    id: string;
    inventoryNumber: string;
    operationalState: string;
  }>;
};

export function toDeviceInstanceDTO(row: DeviceInstanceWithRelations): DeviceInstanceDTO {
  const site = row.area?.site ?? null;
  const parts = [site?.name, row.area?.name, row.room].filter(Boolean);
  const responsibleName = row.responsibleUser?.name ?? row.responsiblePerson;
  const openCls = row.model?.classifications?.find((c) => c.validTo == null) ?? row.model?.classifications?.[0] ?? null;
  const classification = classificationFlagsFromModel(openCls);
  const modelStateRaw = row.model?.state;
  const modelState =
    modelStateRaw === "draft" || modelStateRaw === "review" || modelStateRaw === "released"
      ? modelStateRaw
      : null;
  const instanceState =
    row.state === "review" || row.state === "released" || row.state === "retired"
      ? row.state
      : "draft";
  let equipTrade: string | null = null;
  let equipMfr: string | null = null;
  let equipModel: string | null = null;
  if (!row.modelId && row.characteristicsJson) {
    try {
      const j = JSON.parse(row.characteristicsJson) as Record<string, unknown>;
      if (typeof j.tradeName === "string") equipTrade = j.tradeName;
      if (typeof j.manufacturer === "string") equipMfr = j.manufacturer;
      if (typeof j.modelName === "string") equipModel = j.modelName;
    } catch {
      /* ignore */
    }
  }
  return {
    id: row.id,
    inventoryNumber: row.inventoryNumber,
    serialNumber: row.serialNumber,
    manufacturer: row.model?.manufacturer ?? equipMfr,
    modelName: row.model?.modelName ?? equipModel,
    tradeName: row.model?.tradeName ?? equipTrade,
    modelId: row.modelId,
    kind: row.kind === "equipment" ? "equipment" : "mp",
    protectionClass:
      row.protectionClass === "I" || row.protectionClass === "II" || row.protectionClass === "III"
        ? row.protectionClass
        : null,
    portable: row.portable ?? null,
    electrical: row.electrical !== false,
    productKindCode: row.productKindCode ?? null,
    state: instanceState,
    modelState,
    location: row.area
      ? {
          siteId: site?.id ?? null,
          siteName: site?.name ?? null,
          areaId: row.area.id,
          areaName: row.area.name,
          room: row.room,
          text: parts.join(", "),
        }
      : null,
    commissionedAt: row.commissionedAt?.toISOString() ?? null,
    responsiblePerson: responsibleName,
    responsibleUserId: row.responsibleUserId ?? row.responsibleUser?.id ?? null,
    maintenanceCycleMonths: row.maintenanceCycleMonths ?? null,
    maintenanceAnchorAt: row.maintenanceAnchorAt?.toISOString() ?? null,
    lastMaintainedAt: row.lastMaintainedAt?.toISOString() ?? null,
    nextMaintenanceDueAt: row.nextMaintenanceDueAt?.toISOString() ?? null,
    maintenanceStatus: deriveMaintenanceStatus(row.nextMaintenanceDueAt),
    classification,
    inspectionTags: inspectionTagsFromFlags(classification),
    isReprocessingEquipment: isReprocessingEquipmentDevice({
      productKindCode: row.productKindCode,
      characteristicsJson: row.characteristicsJson,
    }),
    catalogPending: Boolean(modelState && modelState !== "released"),
    retiredAt: row.retiredAt?.toISOString() ?? null,
    decommissionedAt: row.decommissionedAt?.toISOString().slice(0, 10) ?? null,
    retainUntil: row.retainUntil?.toISOString().slice(0, 10) ?? null,
    retentionStatus: retentionStatus({
      state: instanceState,
      retainUntil: row.retainUntil,
    }),
    operationalState: row.operationalState ?? null,
    lockSource: row.lockSource ?? null,
    replacedById: row.replacedById ?? null,
    loanerLender: row.loanerLender ?? row.replacedBy?.loanerLender ?? null,
    replacedBy: row.replacedBy
      ? {
          id: row.replacedBy.id,
          inventoryNumber: row.replacedBy.inventoryNumber,
          loanerLender: row.replacedBy.loanerLender ?? null,
          operationalState: row.replacedBy.operationalState,
        }
      : null,
    replacementFor: (row.replacementFor ?? []).map((d) => ({
      id: d.id,
      inventoryNumber: d.inventoryNumber,
      operationalState: d.operationalState,
    })),
    source: row.source ?? null,
    importHint: row.importHint ?? null,
    importJobId: row.importJobId ?? row.importJob?.id ?? null,
    importFileName: row.importJob?.fileName ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toCapturedArticleDTO(row: CapturedArticle): CapturedArticleDTO {
  return {
    id: row.id,
    name: row.name,
    manufacturer: row.manufacturer,
    number: row.number,
    numberType: row.numberType as CapturedArticleDTO["numberType"],
    nameplateAttachmentId: row.nameplateAttachmentId,
    capturedBy: row.capturedBy,
    capturedAt: row.capturedAt.toISOString(),
    serviceOnly: true,
  };
}

export type ServiceRequestWithRelations = ServiceRequest & {
  statusEvents: StatusEvent[];
  dispatchRecords: DispatchRecord[];
  _count?: { attachments: number };
  executorOrg?: {
    id: string;
    code: string;
    name: string;
    kind: string;
    active: boolean;
  } | null;
  assigneeUser?: { id: string; name: string } | null;
  duty?: {
    id: string;
    title: string | null;
    dutyKey: string;
    basisText: string;
    dueAt: Date | null;
    inspectionTypeCode: string;
  } | null;
  inspectionRuns?: {
    result: string;
    note: string | null;
    performedAt: Date;
    startedAt?: Date | null;
    completedAt?: Date | null;
    performedByName: string;
    dutyPerformanceId: string | null;
    catalogue: { code: string; label: string | null } | null;
    stepResults?: {
      measuredValue: string | null;
      withinLimit: boolean | null;
      confirmed: boolean | null;
      note: string | null;
      step: {
        position: number;
        label: string;
        inputKind: string;
        unit: string | null;
      } | null;
    }[];
  }[];
  performances?: {
    result: string;
    note: string | null;
    performedAt: Date;
    performedBy: string;
  }[];
  maintenanceEvents?: {
    result: string | null;
    resultText: string | null;
    note: string | null;
    performedAt: Date;
    performedBy: string | null;
    kind: string;
  }[];
  subjectInstance?: {
    inventoryNumber: string;
    model: {
      tradeName: string | null;
      modelName: string | null;
      udiDi?: string | null;
    } | null;
  } | null;
  subjectModel?: {
    tradeName: string | null;
    modelName: string | null;
    udiDi: string | null;
    manufacturer: string | null;
  } | null;
  quote?: {
    scopeText: string;
    amountText: string;
    decision: string;
    decidedBy: string | null;
    decidedAt: Date | null;
    decisionNote: string | null;
  } | null;
};

function dispatchRecordDetail(response: string | null, error: string | null): string | null {
  if (error?.trim()) return error.trim();
  if (!response) return null;
  try {
    const r = JSON.parse(response) as Record<string, unknown>;
    if (r.simulated === true) {
      const to = typeof r.to === "string" ? r.to : null;
      const reason = typeof r.reason === "string" ? r.reason : null;
      if (reason === "smtp_disabled") {
        return to ? `SMTP disabled (test) → ${to}` : "SMTP disabled";
      }
      return to ? `Simulated (no SMTP) → ${to}` : "Simulated — no SMTP send";
    }
    if (r.simulated === false && typeof r.to === "string") {
      const id = typeof r.messageId === "string" ? r.messageId : null;
      const photos =
        typeof r.attachmentCount === "number" && r.attachmentCount > 0
          ? ` · ${r.attachmentCount} photo${r.attachmentCount === 1 ? "" : "s"}`
          : "";
      return id ? `Sent → ${r.to} · ${id}${photos}` : `Sent → ${r.to}${photos}`;
    }
    if (r.simulated === false && typeof r.messageId === "string") {
      return `Sent · ${r.messageId}`;
    }
    if (r.mock === true) return "Mock accepted";
    if (typeof r.subject === "string") return r.subject;
    if (typeof r.externalReference === "string") return r.externalReference;
    if (r.body && typeof r.body === "object" && r.reason === undefined) return "Payload prepared";
  } catch {
    return null;
  }
  return null;
}

export function toServiceRequestDTO(row: ServiceRequestWithRelations): ServiceRequestDTO {
  const instanceModel = row.subjectInstance?.model;
  const deviceName =
    instanceModel?.tradeName?.trim() ||
    instanceModel?.modelName?.trim() ||
    row.subjectInstance?.inventoryNumber ||
    row.subjectModel?.tradeName?.trim() ||
    row.subjectModel?.modelName?.trim() ||
    row.subjectModel?.udiDi?.trim() ||
    null;
  return {
    id: row.id,
    reference: row.reference,
    idempotencyKey: row.idempotencyKey,
    subjectType: row.subjectType as ServiceRequestDTO["subjectType"],
    subjectId: row.subjectId,
    serviceType: row.serviceType,
    priority: row.priority,
    note: row.note,
    raisedBy: row.raisedBy,
    siteId: row.siteId,
    locationText: row.locationText,
    accessHint: row.accessHint,
    contact: row.contact,
    deliveryAddress: row.deliveryAddress,
    classification: parseJson<ClassificationSubmissionDTO | null>(row.classification, null),
    state: row.state,
    createdAt: row.createdAt.toISOString(),
    source: row.source ?? "app",
    dutyId: row.dutyId ?? null,
    executorOrgId: row.executorOrgId ?? null,
    executorOrg: row.executorOrg
      ? {
          id: row.executorOrg.id,
          code: row.executorOrg.code,
          name: row.executorOrg.name,
          kind: row.executorOrg.kind,
          active: row.executorOrg.active,
        }
      : null,
    allocatedAt: row.allocatedAt?.toISOString() ?? null,
    allocatedBy: row.allocatedBy ?? null,
    transmittedAt: row.transmittedAt?.toISOString() ?? null,
    allocationLocked: Boolean(row.transmittedAt),
    assigneeUserId: row.assigneeUserId ?? null,
    assigneeName: row.assigneeUser?.name ?? null,
    scheduledAt: row.scheduledAt?.toISOString() ?? null,
    deviceName,
    inventoryNumber: row.subjectInstance?.inventoryNumber ?? null,
    duty: row.duty
      ? {
          id: row.duty.id,
          title: row.duty.title ?? row.duty.dutyKey,
          basisText: row.duty.basisText,
          dueAt: row.duty.dueAt?.toISOString() ?? null,
          inspectionTypeCode: row.duty.inspectionTypeCode,
        }
      : null,
    completionOverview: (() => {
      // Prefer duty-sealed runs; for duty-less K-REP / completed repairs fall back to
      // the latest linked protocol and/or MaintenanceEvent.
      const sealedRun =
        row.inspectionRuns?.find((r) => r.dutyPerformanceId) ??
        (row.state === "completed" || row.state === "rejected"
          ? (row.inspectionRuns?.[0] ?? null)
          : null);
      const performance = row.performances?.[0] ?? null;
      const repairEvent = row.maintenanceEvents?.[0] ?? null;
      if (!sealedRun && !performance && !repairEvent && row.state !== "completed") {
        return null;
      }
      const noteParts = [
        sealedRun?.note?.trim() || null,
        repairEvent?.resultText?.trim() || null,
        repairEvent?.note?.trim() || null,
        performance?.note?.trim() || null,
      ].filter(Boolean);
      const uniqueNotes = [...new Set(noteParts)];
      const protocolSteps = (sealedRun?.stepResults ?? [])
        .filter((sr) => sr.step != null)
        .map((sr) => ({
          position: sr.step!.position,
          label: sr.step!.label,
          inputKind: sr.step!.inputKind,
          unit: sr.step!.unit ?? null,
          measuredValue: sr.measuredValue ?? null,
          withinLimit: sr.withinLimit ?? null,
          confirmed: sr.confirmed ?? null,
          note: sr.note?.trim() || null,
        }))
        .sort((a, b) => a.position - b.position);
      return {
        result:
          repairEvent?.result ??
          sealedRun?.result ??
          performance?.result ??
          "passed",
        note: uniqueNotes.length > 0 ? uniqueNotes.join(" · ") : null,
        completedAt:
          sealedRun?.performedAt?.toISOString() ??
          performance?.performedAt?.toISOString() ??
          repairEvent?.performedAt?.toISOString() ??
          null,
        startedAt: sealedRun?.startedAt?.toISOString() ?? null,
        finishedAt:
          sealedRun?.completedAt?.toISOString() ??
          repairEvent?.performedAt?.toISOString() ??
          null,
        completedBy:
          sealedRun?.performedByName ??
          performance?.performedBy ??
          repairEvent?.performedBy ??
          null,
        catalogueCode: sealedRun?.catalogue?.code ?? null,
        catalogueLabel: sealedRun?.catalogue?.label ?? null,
        nextDueAt: row.duty?.dueAt?.toISOString() ?? null,
        status: row.state,
        protocolSteps,
      };
    })(),
    quote: row.quote
      ? {
          scopeText: row.quote.scopeText,
          amountText: row.quote.amountText,
          decision:
            row.quote.decision === "approved" || row.quote.decision === "rejected"
              ? row.quote.decision
              : "open",
          decidedBy: row.quote.decidedBy,
          decidedAt: row.quote.decidedAt?.toISOString() ?? null,
          decisionNote: row.quote.decisionNote,
        }
      : null,
    fulfilment: row.fulfilment ?? "on_site",
    external: {
      orgName: row.externalOrgName ?? null,
      commissionedAt: row.externalCommissionedAt
        ? row.externalCommissionedAt.toISOString().slice(0, 10)
        : null,
      certificateRef: row.externalCertificateRef ?? null,
      certificateDate: row.externalCertificateDate
        ? row.externalCertificateDate.toISOString().slice(0, 10)
        : null,
      certificateBlobId: row.externalCertificateBlobId ?? null,
      result: row.externalResult ?? null,
      defectsText: row.externalDefectsText ?? null,
    },
    sendIn: {
      shippedAt: row.shippedAt ? row.shippedAt.toISOString().slice(0, 10) : null,
      trackingRef: row.trackingRef ?? null,
      atWorkshopAt: row.atWorkshopAt ? row.atWorkshopAt.toISOString().slice(0, 10) : null,
      returnedAt: row.returnedAt ? row.returnedAt.toISOString().slice(0, 10) : null,
      arrivedAt: row.arrivedAt ? row.arrivedAt.toISOString().slice(0, 10) : null,
    },
    checkType: row.checkType ?? null,
    proposalState: row.proposalState ?? "none",
    mandatory: Boolean(row.mandatory),
    statusEvents: [...row.statusEvents]
      .sort((a, b) => a.changedAt.getTime() - b.changedAt.getTime())
      .map((e) => ({
        state: e.state,
        changedAt: e.changedAt.toISOString(),
        source: e.source,
        actor: e.actor,
        note: e.note,
      })),
    dispatchRecords: row.dispatchRecords.map((d) => ({
      target: d.target,
      timestamp: d.timestamp.toISOString(),
      success: d.success,
      httpStatus: d.httpStatus,
      error: d.error,
      attemptCount: d.attemptCount,
      detail: dispatchRecordDetail(d.response, d.error),
    })),
    attachmentCount: row._count?.attachments ?? 0,
  };
}

export function toDispatchTargetDTO(row: DispatchTarget): DispatchTargetDTO {
  return {
    id: row.id,
    tenantId: row.tenantId,
    type: row.type,
    name: row.name,
    endpoint: row.endpoint,
    auth: parseJson<Record<string, unknown> | null>(row.auth, null),
    mapping: parseJson<Record<string, unknown> | null>(row.mapping, null),
    enabled: row.enabled,
    retryPolicy: parseJson<DispatchTargetDTO["retryPolicy"]>(row.retryPolicy, null),
  };
}

export function toOrderRequestDTO(
  row: OrderRequest & {
    items: OrderItem[];
    statusEvents?: Array<{
      id: string;
      externalState: string;
      source: string;
      eventId: string;
      actorName: string | null;
      invoiceRef: string | null;
      netTotal: { toNumber?: () => number } | number | null;
      receivedAt: Date;
    }>;
  },
): OrderRequestDTO {
  const extended = row as OrderRequest & {
    purpose?: "device" | "parts";
    deviceInstanceId?: string | null;
    externalState?: string;
    externalOrderRef?: string | null;
    externalOrderId?: string | null;
    orderedByName?: string | null;
    lastSubmitError?: string | null;
    netTotalFromSource?: { toNumber?: () => number } | number | null;
    currency?: string | null;
    priceBreakdownJson?: string | null;
    items: Array<
      OrderItem & { gtin?: string | null; priceSource?: string; quantityConfirmed?: number | null }
    >;
  };
  const net =
    extended.netTotalFromSource == null
      ? null
      : typeof extended.netTotalFromSource === "number"
        ? extended.netTotalFromSource
        : typeof extended.netTotalFromSource.toNumber === "function"
          ? extended.netTotalFromSource.toNumber()
          : Number(extended.netTotalFromSource);
  const priceBreakdown = parseJson<OrderRequestDTO["priceBreakdown"]>(
    extended.priceBreakdownJson ?? null,
    null,
  );
  return {
    id: row.id,
    reference: row.reference,
    idempotencyKey: row.idempotencyKey,
    subjectType: row.subjectType as OrderRequestDTO["subjectType"],
    subjectId: row.subjectId,
    deliveryAddress: row.deliveryAddress,
    note: row.note,
    approvalState: row.approvalState,
    state: row.state,
    raisedBy: row.raisedBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    purpose: extended.purpose,
    deviceInstanceId: extended.deviceInstanceId ?? null,
    externalState: extended.externalState,
    externalOrderRef: extended.externalOrderRef ?? null,
    externalOrderId: extended.externalOrderId ?? null,
    orderedByName: extended.orderedByName ?? null,
    netTotalFromSource: net,
    currency: extended.currency ?? null,
    priceBreakdown,
    lastSubmitError: extended.lastSubmitError ?? null,
    itemCount: extended.items.length,
    items: extended.items.map((i) => ({
      id: i.id,
      articleId: i.articleId,
      articleNumber: i.articleNumber,
      description: i.description,
      quantity: i.quantity,
      unitPrice: i.unitPrice,
      gtin: i.gtin ?? null,
      priceSource: i.priceSource,
      quantityConfirmed: i.quantityConfirmed ?? null,
    })),
    statusEvents: row.statusEvents?.map((e) => ({
      id: e.id,
      externalState: e.externalState,
      source: e.source,
      eventId: e.eventId,
      actorName: e.actorName,
      invoiceRef: e.invoiceRef,
      netTotal:
        e.netTotal == null
          ? null
          : typeof e.netTotal === "number"
            ? e.netTotal
            : typeof e.netTotal.toNumber === "function"
              ? e.netTotal.toNumber()
              : Number(e.netTotal),
      receivedAt: e.receivedAt.toISOString(),
    })),
  };
}

export function toSiteDTO(row: {
  id: string;
  name: string;
  code: string | null;
  address: string | null;
  deliveryAddress: string | null;
  stateCode?: string | null;
  areas: { id: string; name: string; _count?: { instances: number } }[];
  mpsbStatus?: "appointed" | "crucial" | "missing";
  headcount?: number | null;
  mpsb?: SiteDTO["mpsb"];
}): SiteDTO {
  return {
    id: row.id,
    name: row.name,
    code: row.code,
    address: row.address,
    deliveryAddress: row.deliveryAddress,
    stateCode: row.stateCode ?? null,
    areas: row.areas.map((a) => ({ id: a.id, name: a.name })),
    deviceCount: row.areas.reduce((sum, a) => sum + (a._count?.instances ?? 0), 0),
    ...(row.mpsbStatus ? { mpsbStatus: row.mpsbStatus } : {}),
    ...(row.headcount !== undefined ? { headcount: row.headcount } : {}),
    ...(row.mpsb !== undefined ? { mpsb: row.mpsb } : {}),
  };
}
