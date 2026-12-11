import { z } from "zod";

const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const createBookEntrySchema = z.object({
  deviceInstanceId: z.string().min(1),
  kind: z.enum(["malfunction", "operating_error", "note"]),
  occurredAt: dateOnly,
  description: z.string().min(1),
  consequence: z.string().optional().nullable(),
  repeatCount: z.number().int().positive().optional().nullable(),
  incidentId: z.string().optional().nullable(),
  correctsEntryId: z.string().optional().nullable(),
});
export type CreateBookEntryInput = z.infer<typeof createBookEntrySchema>;

/** IFU / Gebrauchsanweisung upload from the medical device book. */
export const uploadDeviceBookIfuSchema = z
  .object({
    deviceInstanceId: z.string().min(1),
    dataUrl: z.string().optional().nullable(),
    externalRecordRef: z.string().optional().nullable(),
  })
  .superRefine((val, ctx) => {
    if (!val.dataUrl?.trim() && !val.externalRecordRef?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "File or external reference required",
        path: ["dataUrl"],
      });
    }
  });
export type UploadDeviceBookIfuInput = z.infer<typeof uploadDeviceBookIfuSchema>;

/** Scan-App Störung melden — three-valued harm/outOfService, no defaults. */
export const reportMalfunctionSchema = z.object({
  deviceInstanceId: z.string().min(1),
  kind: z.enum(["malfunction", "operating_error", "note"]),
  occurredAt: dateOnly,
  description: z.string().min(10),
  harm: z.enum(["yes", "no", "unknown"]),
  outOfService: z.enum(["yes", "no"]),
  consequence: z.string().optional().nullable(),
});
export type ReportMalfunctionInput = z.infer<typeof reportMalfunctionSchema>;

export const createIncidentSchema = z.object({
  deviceInstanceId: z.string().optional().nullable(),
  deviceModelId: z.string().optional().nullable(),
  occurredAt: dateOnly,
  noticedAt: dateOnly,
  description: z.string().min(1),
  harmDescription: z.string().optional().nullable(),
  measureTaken: z.string().optional().nullable(),
});
export type CreateIncidentInput = z.infer<typeof createIncidentSchema>;

export const assessIncidentSchema = z
  .object({
    /** null = looked at and still undecided (sets assessedAt). */
    suspectedSerious: z.boolean().nullable(),
    assessmentNote: z.string().optional().nullable(),
  })
  .superRefine((val, ctx) => {
    if (val.suspectedSerious === false && !val.assessmentNote?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Reason required when not suspected serious",
        path: ["assessmentNote"],
      });
    }
  });
export type AssessIncidentInput = z.infer<typeof assessIncidentSchema>;

export const reportIncidentSchema = z.object({
  reportedAt: dateOnly,
  reportReference: z.string().optional().nullable(),
  reportedTo: z.string().optional().nullable(),
  channel: z
    .enum(["authority_portal", "manufacturer_portal", "email", "post", "fax", "other"])
    .optional(),
  manufacturerNotifiedAt: dateOnly.optional().nullable(),
});
export type ReportIncidentInput = z.infer<typeof reportIncidentSchema>;

export const assignIncidentSchema = z.object({
  assignedUserId: z.string().min(1),
  dueAt: dateOnly.optional().nullable(),
});
export type AssignIncidentInput = z.infer<typeof assignIncidentSchema>;

export const createFieldSafetySchema = z.object({
  reference: z.string().min(1),
  manufacturer: z.string().min(1),
  title: z.string().min(1),
  requiredAction: z.string().min(1),
  issuedAt: dateOnly,
  receivedAt: dateOnly,
  dueAt: dateOnly.optional().nullable(),
  affectedScope: z.string().min(1),
  documentRef: z.string().optional().nullable(),
});
export type CreateFieldSafetyInput = z.infer<typeof createFieldSafetySchema>;

export const fieldSafetyAffectedModelSchema = z.object({
  deviceModelId: z.string().optional().nullable(),
  basicUdiDi: z.string().optional().nullable(),
  serialFrom: z.string().optional().nullable(),
  serialTo: z.string().optional().nullable(),
  lotNumber: z.string().optional().nullable(),
  note: z.string().optional().nullable(),
});
export type FieldSafetyAffectedModelInput = z.infer<typeof fieldSafetyAffectedModelSchema>;

export const createFieldSafetyWithDevicesSchema = createFieldSafetySchema.extend({
  /** Devices to enqueue for Abgleich (affected=null until decided). */
  deviceInstanceIds: z.array(z.string().min(1)).default([]),
  /** Structured scope — drives suggestCandidates. */
  affectedModels: z.array(fieldSafetyAffectedModelSchema).default([]),
});
export type CreateFieldSafetyWithDevicesInput = z.infer<typeof createFieldSafetyWithDevicesSchema>;

export const matchFieldSafetyDeviceSchema = z.object({
  deviceInstanceId: z.string().min(1),
  affected: z.boolean().nullable(),
  actionTakenAt: dateOnly.optional().nullable(),
  actionNote: z.string().optional().nullable(),
});
export type MatchFieldSafetyDeviceInput = z.infer<typeof matchFieldSafetyDeviceSchema>;

export const addFieldSafetyAffectedModelsSchema = z.object({
  affectedModels: z.array(fieldSafetyAffectedModelSchema).min(1),
});
export type AddFieldSafetyAffectedModelsInput = z.infer<typeof addFieldSafetyAffectedModelsSchema>;

export const createReprocessingCheckSchema = z.object({
  checkCode: z.string().min(1),
  equipmentDeviceId: z.string().optional().nullable(),
  siteId: z.string().optional().nullable(),
  batchId: z.string().optional().nullable(),
  performedAt: dateOnly,
  passed: z.boolean().optional().nullable(),
  measuredValue: z.string().optional().nullable(),
  withinLimit: z.boolean().optional().nullable(),
  note: z.string().optional().nullable(),
});
export type CreateReprocessingCheckInput = z.infer<typeof createReprocessingCheckSchema>;

export const submitScanRoutineSchema = z.object({
  answers: z
    .array(
      z.object({
        checkCode: z.string().min(1),
        passed: z.boolean().optional().nullable(),
        measuredValue: z.string().optional().nullable(),
      }),
    )
    .min(1),
  note: z.string().optional().nullable(),
});
export type SubmitScanRoutineInput = z.infer<typeof submitScanRoutineSchema>;

export const createReprocessingBatchSchema = z.object({
  equipmentDeviceId: z.string().min(1),
  batchNumber: z.string().min(1),
  programme: z.string().optional().nullable(),
  startedAt: z.string().min(1),
  finishedAt: z.string().optional().nullable(),
  loadPattern: z.string().optional().nullable(),
  processRecordRef: z.string().optional().nullable(),
  items: z
    .array(
      z.object({
        deviceInstanceId: z.string().optional().nullable(),
        label: z.string().optional().nullable(),
        quantity: z.number().int().positive().default(1),
      }),
    )
    .default([]),
});
export type CreateReprocessingBatchInput = z.infer<typeof createReprocessingBatchSchema>;

export const releaseBatchSchema = z.object({
  releaseResult: z.enum(["released", "released_with_conditions", "rejected"]),
  releaseNote: z.string().optional().nullable(),
});
export type ReleaseBatchInput = z.infer<typeof releaseBatchSchema>;

/** Scan-App: create charge with finished run + at least one load item. */
export const createScanChargeSchema = z.object({
  equipmentDeviceId: z.string().min(1),
  batchNumber: z.string().min(1).max(64),
  programme: z.string().min(1).max(120),
  startedAt: z.string().min(1),
  finishedAt: z.string().min(1),
  loadPattern: z.string().max(200).optional().nullable(),
  items: z
    .array(
      z.object({
        label: z.string().min(1).max(200),
        quantity: z.number().int().positive().default(1),
      }),
    )
    .min(1),
});
export type CreateScanChargeInput = z.infer<typeof createScanChargeSchema>;

export const attachScanChargeBelegSchema = z.object({
  dataUrl: z.string().min(20),
  /** Client-computed SHA-256 hex of file bytes; server re-hashes and compares. */
  sha256: z
    .string()
    .regex(/^[a-fA-F0-9]{64}$/)
    .optional()
    .nullable(),
});
export type AttachScanChargeBelegInput = z.infer<typeof attachScanChargeBelegSchema>;

export const releaseScanChargeSchema = z.object({
  releaseResult: z.enum(["released", "released_with_conditions", "rejected"]),
  releaseNote: z.string().optional().nullable(),
  /** Signature intent (PIN/WebAuthn later). */
  confirmSign: z.literal(true),
  answers: z
    .array(
      z.object({
        checkCode: z.string().min(1),
        passed: z.boolean().optional().nullable(),
        measuredValue: z.string().optional().nullable(),
      }),
    )
    .optional()
    .default([]),
});
export type ReleaseScanChargeInput = z.infer<typeof releaseScanChargeSchema>;

export const createConstancyCadenceSchema = z.object({
  deviceInstanceId: z.string().min(1),
  constancyObjectCode: z.string().min(1),
  intervalValue: z.number().int().positive(),
  intervalUnit: z.enum(["months", "years", "working_days"]),
  basisText: z.string().min(1),
  determinedAt: dateOnly,
  /** E87 — A device_protocol | B manual_measurement | C visual */
  captureMode: z
    .enum(["device_protocol", "manual_measurement", "visual"])
    .optional()
    .default("device_protocol"),
  protocolSource: z.string().trim().max(200).optional().nullable(),
  referenceValuesJson: z
    .union([
      z.array(
        z.object({
          name: z.string(),
          value: z.number(),
          unit: z.string(),
          tolerancePct: z.number().optional().nullable(),
          toleranceAbs: z.number().optional().nullable(),
          source: z.string().optional().nullable(),
          asOf: z.string().optional().nullable(),
        }),
      ),
      z.object({ visualCheckpoints: z.array(z.string().min(1)).min(1) }),
    ])
    .optional()
    .nullable(),
});
export type CreateConstancyCadenceInput = z.infer<typeof createConstancyCadenceSchema>;

/** Scan-App Konstanzprüfung — pass / conditions / fail on one open duty. */
export const submitScanKonstanzSchema = z.object({
  dutyId: z.string().min(1),
  result: z.enum(["passed", "passed_with_conditions", "failed", "deviation"]),
  note: z.string().optional().nullable(),
  performedAt: dateOnly.optional().nullable(),
  captureMode: z
    .enum(["device_protocol", "manual_measurement", "visual"])
    .optional()
    .nullable(),
  measurements: z
    .array(
      z.object({
        name: z.string(),
        value: z.number(),
        unit: z.string(),
        withinLimit: z.boolean().optional(),
      }),
    )
    .optional()
    .nullable(),
  visualFindings: z
    .array(
      z.object({
        point: z.string(),
        ok: z.boolean(),
        finding: z.string().optional().nullable(),
      }),
    )
    .optional()
    .nullable(),
});
export type SubmitScanKonstanzInput = z.infer<typeof submitScanKonstanzSchema>;

/** E87 / R34 — clinic constancy routine capture (source=routine). */
export const constancyRoutineCompleteSchema = z.object({
  dutyId: z.string().min(1),
  captureMode: z.enum(["device_protocol", "manual_measurement", "visual"]),
  result: z.enum(["passed", "failed", "deviation"]),
  performedAt: dateOnly.optional().nullable(),
  note: z.string().optional().nullable(),
  attachmentBlobId: z.string().optional().nullable(),
  /** Mode A: protocol PDF/image as data URL when blob id not provided. */
  dataUrl: z.string().trim().max(8_000_000).optional().nullable(),
  measurements: z
    .array(
      z.object({
        name: z.string(),
        value: z.number(),
        unit: z.string(),
        withinLimit: z.boolean().optional(),
      }),
    )
    .optional()
    .nullable(),
  /** Mode C: unchecked points need finding text. */
  visualFindings: z
    .array(z.object({ point: z.string(), ok: z.boolean(), finding: z.string().optional().nullable() }))
    .optional()
    .nullable(),
});
export type ConstancyRoutineCompleteInput = z.infer<typeof constancyRoutineCompleteSchema>;

export const resolveConstancyDeviationSchema = z.object({
  action: z.enum(["lock", "continue"]),
  reason: z.string().trim().max(2000).optional().nullable(),
  note: z.string().trim().max(2000).optional().nullable(),
});
export type ResolveConstancyDeviationInput = z.infer<typeof resolveConstancyDeviationSchema>;

export const createAuthorityInspectionSchema = z.object({
  siteId: z.string().optional().nullable(),
  authorityKind: z.enum([
    "health_office",
    "device_authority",
    "occupational_safety",
    "metrology",
    "medical_board",
    "other",
  ]),
  authorityName: z.string().min(1),
  legalBasis: z.string().optional().nullable(),
  announcedAt: dateOnly.optional().nullable(),
  visitedAt: dateOnly,
  protocolReceivedAt: dateOnly.optional().nullable(),
  protocolRef: z.string().optional().nullable(),
  feeEur: z.number().optional().nullable(),
  checklistCode: z.string().optional().nullable(),
  disclosureSessionId: z.string().optional().nullable(),
  note: z.string().optional().nullable(),
});
export type CreateAuthorityInspectionInput = z.infer<typeof createAuthorityInspectionSchema>;

/** Protocol, fee and legal basis arrive days to weeks after the visit. */
export const updateAuthorityInspectionSchema = z
  .object({
    authorityName: z.string().trim().min(1),
    siteId: z.string().nullable(),
    legalBasis: z.string().nullable(),
    announcedAt: dateOnly.nullable(),
    visitedAt: dateOnly,
    protocolReceivedAt: dateOnly.nullable(),
    protocolRef: z.string().nullable(),
    feeEur: z.number().nonnegative().nullable(),
    note: z.string().nullable(),
  })
  .partial();
export type UpdateAuthorityInspectionInput = z.infer<typeof updateAuthorityInspectionSchema>;

export const createAuthorityFindingSchema = z.object({
  itemNo: z.string().trim().min(1),
  description: z.string().trim().min(1),
  legalBasis: z.string().optional().nullable(),
  /** Set by the authority in the protocol — never derived. */
  dueAt: dateOnly,
  deviceInstanceId: z.string().optional().nullable(),
  /** Inventory number; resolved server-side to deviceInstanceId. */
  deviceCode: z.string().trim().optional().nullable(),
});
export type CreateAuthorityFindingInput = z.infer<typeof createAuthorityFindingSchema>;

export const remediateFindingSchema = z.object({
  remediationNote: z.string().trim().min(1),
  remediatedAt: dateOnly,
  evidenceBlobId: z.string().optional().nullable(),
  /** Proof file as data URL; stored as AttachmentBlob and linked as evidence. */
  evidenceDataUrl: z.string().trim().max(8_000_000).optional().nullable(),
  evidenceFileName: z.string().trim().max(255).optional().nullable(),
  /** When set, creates AuthorityNotification (finding_remediation). */
  notifyRecipient: z.string().optional().nullable(),
});
export type RemediateFindingInput = z.infer<typeof remediateFindingSchema>;

const notificationChannel = z.enum([
  "authority_portal",
  "manufacturer_portal",
  "email",
  "post",
  "fax",
  "other",
]);

const notificationKind = z.enum([
  "incident",
  "finding_remediation",
  "radiation",
  "accident",
  "metrology",
  "other",
]);

const authorityKind = z.enum([
  "health_office",
  "device_authority",
  "occupational_safety",
  "metrology",
  "medical_board",
  "other",
]);

/** Explicit record of an outbound authority/manufacturer notification (does not transmit). */
export const recordAuthorityNotificationSchema = z
  .object({
    kind: notificationKind,
    recipientName: z.string().trim().min(1),
    channel: notificationChannel,
    subject: z.string().trim().min(1),
    bodyText: z.string().optional().nullable(),
    sentAt: dateOnly,
    reference: z.string().optional().nullable(),
    dueAt: dateOnly.optional().nullable(),
    authorityKind: authorityKind.optional().nullable(),
    incidentId: z.string().min(1).optional().nullable(),
    findingId: z.string().min(1).optional().nullable(),
    deviceInstanceId: z.string().min(1).optional().nullable(),
    siteId: z.string().min(1).optional().nullable(),
    documents: z
      .array(
        z.object({
          role: z.enum(["submission", "acknowledgement", "response", "attachment"]),
          externalRef: z.string().optional().nullable(),
          dataUrl: z.string().trim().max(8_000_000).optional().nullable(),
        }),
      )
      .max(5)
      .optional(),
  })
  .superRefine((val, ctx) => {
    const subjects = [val.incidentId, val.findingId, val.deviceInstanceId, val.siteId].filter(
      Boolean,
    );
    if (subjects.length !== 1) {
      ctx.addIssue({
        code: "custom",
        message: "Exactly one of incidentId, findingId, deviceInstanceId, siteId is required",
      });
    }
  });
export type RecordAuthorityNotificationInput = z.infer<typeof recordAuthorityNotificationSchema>;

export const openDisclosureSchema = z.object({
  /** Absolute expiry ISO — or use durationMinutes (preferred for v26.1). */
  expiresAt: z.string().min(1).optional(),
  durationMinutes: z.number().int().min(15).max(720).optional().default(240),
  audience: z.string().min(1),
  /** Inspector / authority officer present at the visit. */
  inspectorName: z.string().min(1),
  purpose: z.string().optional().nullable(),
  scope: z.array(z.string()).min(1),
  siteId: z.string().optional().nullable(),
  checklistCode: z.string().optional().nullable(),
  participants: z.string().optional().nullable(),
});
export type OpenDisclosureInput = z.infer<typeof openDisclosureSchema>;

/** Authority Mappe PDF (v26.1 increment 2 / Path B). */
export const dossierPdfSchema = z.object({
  list: z.string().min(1),
  siteId: z.string().optional().nullable(),
  /** Dossier section keys; omit/empty = all sections present on the checklist. */
  sections: z.array(z.string()).optional(),
  locale: z.enum(["de", "en"]).optional().default("en"),
});
export type DossierPdfInput = z.infer<typeof dossierPdfSchema>;

export const discloseResourceSchema = z.object({
  resource: z.string().min(1),
  resourceId: z.string().optional().nullable(),
  label: z.string().min(1),
});
export type DiscloseResourceInput = z.infer<typeof discloseResourceSchema>;

export const setReadinessSchema = z.object({
  externalReady: z.boolean(),
  documentRef: z.string().max(2000).optional().nullable(),
  /** New proof document (data URL); replaces any previous one. */
  documentDataUrl: z.string().max(8 * 1024 * 1024).optional(),
  documentFileName: z.string().max(255).optional(),
  removeDocument: z.boolean().optional(),
});
export type SetReadinessInput = z.infer<typeof setReadinessSchema>;

export const proveFindingSchema = z.object({
  provenAt: dateOnly,
});
export type ProveFindingInput = z.infer<typeof proveFindingSchema>;

export const disputeFindingSchema = z.object({
  disputedReason: z.string().min(1),
});
export type DisputeFindingInput = z.infer<typeof disputeFindingSchema>;

export const setRoleDashboardTilesSchema = z.object({
  role: z.enum(["superadmin", "device_admin", "security_officer", "user"]),
  tileKeys: z.array(z.string()),
});
export type SetRoleDashboardTilesInput = z.infer<typeof setRoleDashboardTilesSchema>;
