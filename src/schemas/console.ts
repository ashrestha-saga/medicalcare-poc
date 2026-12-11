import { z } from "zod";
import { CONTRACT_SCOPE_TOKENS, normalizeContractScope } from "@/constants/partnerPermissions";

export const operatingModelSchema = z.enum(["provider_operated", "institution_operated"]);

export const tenantCodeSchema = z
  .string()
  .trim()
  .transform((v) => v.toUpperCase())
  .refine((v) => /^T-[A-Z0-9]{2,12}$/.test(v), {
    message: "Tenant identifier must look like T-XXX.",
  });

const scopeSchema = z
  .array(z.string())
  .min(1, "Select at least one scope of services.")
  .transform((raw) => normalizeContractScope(raw))
  .refine((tokens) => tokens.length > 0, {
    message: "Select at least one recognised scope.",
  })
  .refine((tokens) => tokens.every((t) => (CONTRACT_SCOPE_TOKENS as readonly string[]).includes(t)), {
    message: "Unknown scope token.",
  });

export const createClinicSchema = z
  .object({
    name: z.string().trim().min(1, "Institution name is required.").max(191),
    street: z.string().trim().max(191).optional().or(z.literal("")),
    postalCode: z.string().trim().min(1, "Postal code is required.").max(32),
    city: z.string().trim().min(1, "City is required.").max(191),
    country: z
      .string()
      .trim()
      .max(2)
      .optional()
      .or(z.literal(""))
      .transform((v) => (v ? v.toUpperCase() : "DE")),
    tenantCode: tenantCodeSchema,
    siteName: z.string().trim().min(1, "First site is required.").max(191),
    contactName: z.string().trim().max(191).optional().or(z.literal("")),
    contactEmail: z
      .string()
      .trim()
      .min(1, "Contact email address is required.")
      .email("Enter a valid contact email.")
      .max(200),
    mpsbName: z.string().trim().max(191).optional().or(z.literal("")),
    validFrom: z
      .string()
      .trim()
      .refine((v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)), {
        message: "Contract start must be YYYY-MM-DD.",
      }),
    billingRef: z.string().trim().max(191).optional().or(z.literal("")),
    avvRef: z.string().trim().max(191).optional().or(z.literal("")),
    operatingModel: operatingModelSchema,
    scope: scopeSchema,
  })
  .superRefine((val, ctx) => {
    if (val.operatingModel === "provider_operated" && !val.avvRef?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "AVV reference is required for provider-operated customers.",
        path: ["avvRef"],
      });
    }
  });

/** Form state before transforms (tenant code uppercasing, scope normalisation). */
export type CreateClinicInput = z.input<typeof createClinicSchema>;
export type CreateClinicParsed = z.output<typeof createClinicSchema>;

export const updateClinicContractSchema = z.object({
  validFrom: z
    .string()
    .trim()
    .refine((v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)), {
      message: "Contract start must be YYYY-MM-DD.",
    })
    .optional(),
  validTo: z
    .string()
    .trim()
    .nullable()
    .optional()
    .refine((v) => v == null || v === "" || (/^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v))), {
      message: "Contract end must be YYYY-MM-DD or empty.",
    }),
  billingRef: z.string().trim().max(191).nullable().optional(),
  avvRef: z.string().trim().max(191).nullable().optional(),
  operatingModel: operatingModelSchema.optional(),
  scope: scopeSchema.optional(),
});

export type UpdateClinicContractParsed = z.infer<typeof updateClinicContractSchema>;

/** Partner Customer → Contract: due-date auto-assign for the managed clinic. */
export const partnerAutoAssignSettingsSchema = z
  .object({
    enabled: z.boolean().optional(),
    horizonDays: z.number().int().min(0).max(90).optional(),
  })
  .refine((v) => v.enabled !== undefined || v.horizonDays !== undefined, {
    message: "Provide enabled and/or horizonDays.",
  });

export type PartnerAutoAssignSettingsParsed = z.infer<typeof partnerAutoAssignSettingsSchema>;

export const consoleStaffSkillDraftSchema = z.object({
  skillCode: z.string().trim().min(1).max(64),
  levelCode: z.string().trim().min(1).max(64),
  validUntil: z
    .string()
    .trim()
    .nullable()
    .optional()
    .refine((v) => v == null || v === "" || /^\d{4}-\d{2}-\d{2}$/.test(v), {
      message: "Date must be YYYY-MM-DD or empty.",
    }),
  evidenceRef: z.string().trim().max(300).nullable().optional(),
});

export const consoleStaffInviteSchema = z.object({
  email: z.string().trim().email().max(200),
  name: z.string().trim().max(120).optional().nullable(),
  appRole: z.enum(["admin", "service_lead", "inspector", "order", "management"]),
  jobTitle: z.string().trim().max(120).nullable().optional(),
  validFrom: z
    .string()
    .trim()
    .nullable()
    .optional()
    .refine((v) => v == null || v === "" || /^\d{4}-\d{2}-\d{2}$/.test(v), {
      message: "Date must be YYYY-MM-DD or empty.",
    }),
  dispatchOrigin: z.enum(["home", "partner_site", "organisation"]).nullable().optional(),
  originPostalCode: z.string().trim().max(20).nullable().optional(),
  originCity: z.string().trim().max(120).nullable().optional(),
  radiusKm: z.number().int().min(0).max(2000).nullable().optional(),
  skills: z.array(consoleStaffSkillDraftSchema).max(30).optional(),
});

export const consoleStaffPatchSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  jobTitle: z.string().trim().max(120).nullable().optional(),
  appRole: z.enum(["admin", "service_lead", "inspector", "order", "management"]).optional(),
  validFrom: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD")
    .optional(),
  dispatchOrigin: z.enum(["home", "partner_site", "organisation"]).optional(),
  originPostalCode: z.string().trim().max(20).nullable().optional(),
  originCity: z.string().trim().max(120).nullable().optional(),
  radiusKm: z.number().int().min(0).max(2000).nullable().optional(),
});

export const consoleStaffSkillCreateSchema = consoleStaffSkillDraftSchema;

export const consoleStaffQualificationCreateSchema = z.object({
  qualificationCode: z.string().trim().min(1).max(64),
  validUntil: z
    .string()
    .trim()
    .nullable()
    .optional()
    .refine((v) => v == null || v === "" || /^\d{4}-\d{2}-\d{2}$/.test(v), {
      message: "Date must be YYYY-MM-DD or empty.",
    }),
  evidenceRef: z.string().trim().max(300).nullable().optional(),
});

export const consoleStaffAssignSchema = z.object({
  tenantIds: z.array(z.string().trim().min(1)).max(50),
});

/** Assign or revoke one staff membership on one managed tenant (customer detail). */
export const consoleTenantStaffAssignSchema = z.object({
  membershipId: z.string().trim().min(1),
  assigned: z.boolean(),
});

export type ConsoleTenantStaffAssignParsed = z.infer<typeof consoleTenantStaffAssignSchema>;
export type ConsoleStaffInviteParsed = z.infer<typeof consoleStaffInviteSchema>;
export type ConsoleStaffPatchParsed = z.infer<typeof consoleStaffPatchSchema>;
export type ConsoleStaffSkillCreateParsed = z.infer<typeof consoleStaffSkillCreateSchema>;
export type ConsoleStaffQualificationCreateParsed = z.infer<
  typeof consoleStaffQualificationCreateSchema
>;

const appointmentInputSchema = z
  .string()
  .trim()
  .nullable()
  .optional()
  .refine(
    (v) =>
      v == null ||
      v === "" ||
      /^\d{4}-\d{2}-\d{2}$/.test(v) ||
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:?\d{2})?$/.test(v),
    {
      message: "Appointment must be a date or date-time (YYYY-MM-DD or YYYY-MM-DDTHH:mm).",
    },
  );

export const dispositionAssignSchema = z.object({
  executorOrgId: z.string().trim().min(1).nullable().optional(),
  assigneeUserId: z.string().trim().min(1).nullable().optional(),
  scheduledAt: appointmentInputSchema,
  /** D2 — attach order to an existing ServiceVisit. */
  visitId: z.string().trim().min(1).nullable().optional(),
  /** E79 — Serviceleitung/GF override when manufacturer training gate blocks. */
  gateOverrideReason: z.string().trim().min(1).max(2000).optional().nullable(),
});

export type DispositionAssignParsed = z.infer<typeof dispositionAssignSchema>;

/** Advance one disposition step; optional appointment applied on this click only. */
export const dispositionAdvanceSchema = z.object({
  scheduledAt: appointmentInputSchema,
});

export type DispositionAdvanceParsed = z.infer<typeof dispositionAdvanceSchema>;

/** Take-over has no body fields; reject unknown keys. */
export const dispositionTakeOverSchema = z.object({}).strict();

export type DispositionTakeOverParsed = z.infer<typeof dispositionTakeOverSchema>;

/** Client-side portfolio contractor filter. */
export const portfolioContractorFilterSchema = z.enum(["all", "ours", "others"]);
export type PortfolioContractorFilter = z.infer<typeof portfolioContractorFilterSchema>;

/** Client-side dispatch pipeline filter. */
export const dispatchPipelineFilterSchema = z.enum([
  "all",
  "needs_handler",
  "needs_appointment",
  "scheduled",
  "in_progress",
  "done",
]);
export type DispatchPipelineFilter = z.infer<typeof dispatchPipelineFilterSchema>;

export const consoleExternalInviteSchema = z.object({
  email: z.string().trim().email().max(200),
  name: z.string().trim().max(120).optional().nullable(),
  employerOrganisationId: z.string().trim().min(1),
  commissionedFrom: z
    .string()
    .trim()
    .refine((v) => /^\d{4}-\d{2}-\d{2}$/.test(v), { message: "Commission start must be YYYY-MM-DD." }),
  commissionedTo: z
    .string()
    .trim()
    .refine((v) => /^\d{4}-\d{2}-\d{2}$/.test(v), { message: "Commission end must be YYYY-MM-DD." }),
  liabilityUntil: z
    .string()
    .trim()
    .refine((v) => /^\d{4}-\d{2}-\d{2}$/.test(v), { message: "Liability end must be YYYY-MM-DD." }),
  liabilitySumEur: z.number().int().positive().nullable().optional(),
  originPostalCode: z.string().trim().max(20).nullable().optional(),
  originCity: z.string().trim().max(120).nullable().optional(),
  radiusKm: z.number().int().min(0).max(2000).nullable().optional(),
  skills: z.array(consoleStaffSkillDraftSchema).max(30).optional(),
});

export type ConsoleExternalInviteParsed = z.infer<typeof consoleExternalInviteSchema>;

export const consoleExternalUpdateSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  employerOrganisationId: z.string().trim().min(1).nullable().optional(),
  commissionedFrom: z
    .string()
    .trim()
    .refine((v) => /^\d{4}-\d{2}-\d{2}$/.test(v))
    .optional(),
  commissionedTo: z
    .string()
    .trim()
    .refine((v) => /^\d{4}-\d{2}-\d{2}$/.test(v))
    .optional(),
  liabilityUntil: z
    .string()
    .trim()
    .refine((v) => /^\d{4}-\d{2}-\d{2}$/.test(v))
    .optional(),
  liabilitySumEur: z.number().int().positive().nullable().optional(),
  originPostalCode: z.string().trim().max(20).nullable().optional(),
  originCity: z.string().trim().max(120).nullable().optional(),
  radiusKm: z.number().int().min(0).max(2000).nullable().optional(),
  validTo: z
    .string()
    .trim()
    .nullable()
    .optional()
    .refine((v) => v == null || v === "" || /^\d{4}-\d{2}-\d{2}$/.test(v)),
});

export type ConsoleExternalUpdateParsed = z.infer<typeof consoleExternalUpdateSchema>;

/** POST /api/partner/visits — create or update a ServiceVisit. */
export const upsertServiceVisitSchema = z.object({
  id: z.string().trim().min(1).optional(),
  tenantId: z.string().trim().min(1),
  siteId: z.string().trim().min(1).nullable().optional(),
  plannedAt: z.string().trim().nullable().optional(),
  startedAt: z.string().trim().nullable().optional(),
  completedAt: z.string().trim().nullable().optional(),
  technicianUserId: z.string().trim().min(1).nullable().optional(),
  note: z.string().trim().max(2000).nullable().optional(),
});

export type UpsertServiceVisitInput = z.infer<typeof upsertServiceVisitSchema>;

/** GET /api/partner/field-safety/preview */
export const fieldSafetyPreviewQuerySchema = z.object({
  modelLabel: z.string().trim().min(1).max(200),
  manufacturer: z.string().trim().max(200).optional(),
});

export type FieldSafetyPreviewQuery = z.infer<typeof fieldSafetyPreviewQuerySchema>;

/** POST /api/partner/field-safety/rollout */
export const fieldSafetyRolloutBodySchema = z.object({
  reference: z.string().trim().min(1).max(200),
  title: z.string().trim().min(1).max(500),
  manufacturer: z.string().trim().min(1).max(200),
  requiredAction: z.string().trim().min(1).max(2000),
  affectedScope: z.string().trim().max(2000).optional(),
  modelLabel: z.string().trim().max(200).optional(),
  dueAt: z.string().trim().nullable().optional(),
  tenantIds: z.array(z.string().trim().min(1)).min(1),
});

export type FieldSafetyRolloutBody = z.infer<typeof fieldSafetyRolloutBodySchema>;

/** POST /api/partner/nav-usage — D7 increment. */
export const partnerNavUsageSchema = z.object({
  surface: z.enum(["console", "inspect"]),
  navKey: z.string().trim().min(1).max(80),
});

export type PartnerNavUsageInput = z.infer<typeof partnerNavUsageSchema>;

/** POST /api/partner/due-dates/[dutyId]/assign */
export const partnerDueDateAssignSchema = z.object({
  note: z.string().trim().max(2000).optional(),
});

export type PartnerDueDateAssignInput = z.infer<typeof partnerDueDateAssignSchema>;
