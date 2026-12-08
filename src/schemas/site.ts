import { z } from "zod";

const areaNameSchema = z.string().trim().min(1, "Area name is required.").max(120);

const isoDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.")
  .optional()
  .nullable()
  .transform((v) => (v && v.length ? v : null));

/** Headcount + § 6 MPSB appointment (locations:update — clinic admin / partner). */
export const siteMpsbUpdateSchema = z.object({
  headcount: z.number().int().min(0).max(100_000).optional().nullable(),
  personName: z
    .string()
    .trim()
    .max(191)
    .optional()
    .nullable()
    .transform((v) => (v && v.length ? v : null)),
  functionalEmail: z
    .string()
    .trim()
    .max(191)
    .optional()
    .nullable()
    .transform((v) => (v && v.length ? v : null)),
  appointedFrom: isoDateSchema,
  appointedTo: isoDateSchema,
  documentRef: z
    .string()
    .trim()
    .max(500)
    .optional()
    .nullable()
    .transform((v) => (v && v.length ? v : null)),
  /** When true, stamp publishedAt = today (required for commissioning). */
  publish: z.boolean().optional(),
});

export const createSiteSchema = z.object({
  name: z.string().trim().min(1, "Designation is required.").max(200),
  code: z
    .string()
    .trim()
    .max(40)
    .optional()
    .nullable()
    .transform((v) => (v && v.length ? v : null)),
  address: z
    .string()
    .trim()
    .max(500)
    .optional()
    .nullable()
    .transform((v) => (v && v.length ? v : null)),
  deliveryAddress: z
    .string()
    .trim()
    .max(500)
    .optional()
    .nullable()
    .transform((v) => (v && v.length ? v : null)),
  /** ISO Bundesland e.g. DE-NW — never derived from postal code. */
  stateCode: z
    .string()
    .trim()
    .max(16)
    .optional()
    .nullable()
    .transform((v) => (v && v.length ? v : null)),
  areaNames: z.array(areaNameSchema).max(100).optional().default([]),
});

export const updateSiteSchema = createSiteSchema.extend({
  mpsb: siteMpsbUpdateSchema.optional(),
});

export type CreateSiteInput = z.infer<typeof createSiteSchema>;
export type UpdateSiteInput = z.infer<typeof updateSiteSchema>;
export type SiteMpsbUpdateInput = z.infer<typeof siteMpsbUpdateSchema>;
