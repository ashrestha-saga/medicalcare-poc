import type { DeviceDutyDTO } from "./registration";

export type DeviceModelSource = "manual" | "catalog" | "beudamed";

/** Open model classification flags used for service-type filtering (scan flow). */
export interface DeviceModelClassificationFlags {
  annex1: boolean | null;
  annex2: boolean | null;
  softwareClass: string | null;
  radiation: boolean | null;
}

export interface DeviceModelDTO {
  id: string;
  basicUdiDi: string | null;
  udiDi: string | null;
  gtins: string[];
  manufacturer: string | null;
  manufacturerSrn: string | null;
  tradeName: string | null;
  modelName: string | null;
  riskClass: string | null;
  emdnCode: string | null;
  gmdnCode: string | null;
  source: DeviceModelSource;
  sourceFetchedAt: string | null;
  version: number;
  state: "draft" | "review" | "released";
  /** Default maintenance interval in months for new inventory copies. */
  maintenanceCycleMonths: number | null;
  /**
   * Open DeviceModelClassification when loaded (resolve / catalog).
   * Null when unknown or not yet classified — service dropdown then shows always-on types only.
   */
  classification?: DeviceModelClassificationFlags | null;
}

export interface DeviceLocationDTO {
  siteId: string | null;
  siteName: string | null;
  areaId: string | null;
  areaName: string | null;
  room: string | null;
  /** Human readable "Site / Area / Room" for pre-filling the location form. */
  text: string;
}

export interface DeviceInstanceDTO {
  id: string;
  inventoryNumber: string;
  serialNumber: string | null;
  manufacturer: string | null;
  modelName: string | null;
  tradeName: string | null;
  modelId: string | null;
  /** E86 — medical product (default) vs non-medical Betriebsmittel. */
  kind: "mp" | "equipment";
  protectionClass: "I" | "II" | "III" | null;
  portable: boolean | null;
  electrical: boolean;
  productKindCode: string | null;
  /** Instance lifecycle: draft | review | released | retired */
  state: "draft" | "review" | "released" | "retired";
  /**
   * Linked catalog model state (`draft` | `review` | `released`).
   * While not `released`, inventory row is pending catalog review (fade + lock edit).
   */
  modelState: "draft" | "review" | "released" | null;
  location: DeviceLocationDTO | null;
  commissionedAt: string | null;
  responsiblePerson: string | null;
  responsibleUserId: string | null;
  /** Instance maintenance interval (months); copied from model at inventarize. */
  maintenanceCycleMonths: number | null;
  maintenanceAnchorAt: string | null;
  lastMaintainedAt: string | null;
  nextMaintenanceDueAt: string | null;
  /** Derived: ok | due | overdue | unset */
  maintenanceStatus: "ok" | "due" | "overdue" | "unset";
  /** Confirmed classification on the instance, if one exists. */
  classification: {
    annex1: boolean | null;
    annex2: boolean | null;
    softwareClass: string | null;
    radiation: boolean | null;
    confirmedBy: string | null;
    confirmedAt: string | null;
  } | null;
  /**
   * Display tags for capturer inventory (STK / MTK / StrSchV / …)
   * from open model classification on the linked DeviceModel.
   */
  inspectionTags: string[];
  /** True when this exemplar is reprocessing equipment (Aufbereitungsgerät). */
  isReprocessingEquipment: boolean;
  /** True when linked catalog model is not yet released. */
  catalogPending: boolean;
  /** Workflow retire timestamp. */
  retiredAt: string | null;
  /** § 13 legal decommission day (retention clock start). */
  decommissionedAt: string | null;
  /** § 13 Abs. 3 — book may be purged only on/after this date. */
  retainUntil: string | null;
  /** Derived: none | under_retention | purge_allowed */
  retentionStatus: "none" | "under_retention" | "purge_allowed";
  /** E73 — operational lock / loaner state (repairs package). */
  operationalState?: string | null;
  lockSource?: string | null;
  replacedById?: string | null;
  loanerLender?: string | null;
  /** Linked loaner when this unit is replaced (from `replacedBy`). */
  replacedBy?: {
    id: string;
    inventoryNumber: string;
    loanerLender: string | null;
    operationalState: string;
  } | null;
  /** When this unit is a loaner: defective unit(s) it replaces. */
  replacementFor?: Array<{
    id: string;
    inventoryNumber: string;
    operationalState: string;
  }>;
  /** wizard | manual | import | scan | external */
  source?: string | null;
  /** Provenance when source=import (file · sheet · row). */
  importHint?: string | null;
  importJobId?: string | null;
  importFileName?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

/** Model-level classification shown on inventory detail/edit — never writable from instance forms. */
export interface ModelClassificationDTO {
  annex1: boolean | null;
  annex2: boolean | null;
  softwareClass: string | null;
  radiation: boolean | null;
  confidence: string | null;
  source: string | null;
  instanceCount: number;
}

export interface DeviceCourseEventDTO {
  label: string;
  at: string;
  actor: string | null;
  actorKind?: string | null;
  organisationName?: string | null;
}

/** Detail payload for inventory view / admin edit. */
export interface DeviceInstanceDetailDTO extends DeviceInstanceDTO {
  udiDi: string | null;
  modelSource: DeviceModelSource | null;
  modelState: DeviceModelDTO["state"] | null;
  /** Model default cycle (for reference / inventarize hints). */
  modelMaintenanceCycleMonths: number | null;
  /** Always from the linked model (open DeviceModelClassification) — not editable on the instance. */
  modelClassification: ModelClassificationDTO | null;
  course: DeviceCourseEventDTO[];
  /** Open (unsuspended) duties from the latest release snapshot. */
  duties: DeviceDutyDTO[];
  /** Earliest applicable duty dueAt — not the Wartung-only nextMaintenanceDueAt. */
  nextObligationDueAt: string | null;
  /** E77 — open send-in repair on this device (clinic chip), if any. */
  openSendInRepair: { reference: string; state: string } | null;
  /** E90 — latest Prüfplakette per duty key (STK/DGUV). */
  latestLabels: Array<{
    dutyKey: string;
    labelNumber: string;
    labelNextDue: string | null;
    performedAt: string;
  }>;
  /** Open import_review clarifications (identity drift / new duty key from file). */
  openImportReviews?: Array<{ id: string; label: string; deferredAt: string }>;
}

export type CapturedNumberType = "gtin" | "pzn" | "manufacturer" | "none";

/** DAT-302a — always service-only. */
export interface CapturedArticleDTO {
  id: string;
  name: string;
  manufacturer: string | null;
  number: string | null;
  numberType: CapturedNumberType;
  nameplateAttachmentId: string | null;
  capturedBy: string | null;
  capturedAt: string;
  serviceOnly: true;
}

/** Active § 6 MPSB appointment on a site (null fields when none). */
export interface SiteMpsbDTO {
  id: string | null;
  personName: string;
  functionalEmail: string | null;
  /** ISO date YYYY-MM-DD */
  appointedFrom: string | null;
  appointedTo: string | null;
  publishedAt: string | null;
  documentRef: string | null;
}

export interface SiteDTO {
  id: string;
  name: string;
  /** Short site identifier (optional). */
  code: string | null;
  address: string | null;
  /** Goods receiving — spare parts; distinct from deployment address. */
  deliveryAddress: string | null;
  /** ISO Bundesland e.g. DE-NW for authority checklists. */
  stateCode: string | null;
  areas: { id: string; name: string }[];
  /** Devices mapped via areas under this site. */
  deviceCount: number;
  /**
   * § 6 MPSB status when enriched:
   * - appointed: published appointment
   * - crucial: headcount &gt; threshold, no published appointment (commissioning-critical)
   * - missing: no published appointment, headcount at/under threshold or unknown
   */
  mpsbStatus?: "appointed" | "crucial" | "missing";
  /** Latest headcount for the site (detail/edit). */
  headcount?: number | null;
  /** Active MPSB appointment (detail/edit). */
  mpsb?: SiteMpsbDTO | null;
}
