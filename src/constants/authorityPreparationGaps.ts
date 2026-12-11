/**
 * Static gap catalogue keyed by dossier section (v26.1 PREPARATION_GAPS).
 * Queries are evaluated in begehPrepService / preparationService.
 *
 * Every gap counts exactly what its `target` view shows as open (same unit,
 * same site filter), so the badge and the destination always agree.
 */

export type PreparationGapCode =
  | "draft_devices"
  | "open_daily_equipment"
  | "open_daily_water"
  | "open_daily_sterile"
  | "unreleased_batches"
  | "unassessed_incidents"
  | "unreported_incidents"
  | "missing_constancy_cadence"
  | "field_safety_unmatched"
  | "open_clarifications"
  | "missing_duty_overlap";

export type PreparationGapDef = {
  code: PreparationGapCode;
  /** Deep link into the app that holds the open state. */
  target: string;
  /**
   * Checklist item that owns this gap, by checklist code → position.
   * Without an entry the gap lands on the first covered item of its section.
   */
  itemPositions?: Record<string, number>;
  /** The target view honours the authority site filter. */
  siteAware: boolean;
};

/** Gaps that land on a dossier section — and thus on one checklist item mapping there. */
export const PREPARATION_GAPS: Record<string, PreparationGapDef[]> = {
  bestandsverzeichnis: [
    {
      code: "draft_devices",
      target: "/devices?state=draft",
      itemPositions: { "CL-MP-DE": 1 },
      siteAware: true,
    },
  ],
  aufbereitung: [
    {
      code: "open_daily_equipment",
      target: "/reprocessing?section=checks&scope=equipment&openToday=1",
      itemPositions: { "CL-MP-DE": 16, "CL-HYG-DE": 5 },
      siteAware: true,
    },
    {
      code: "open_daily_water",
      target: "/reprocessing?section=checks&scope=water,chemistry&openToday=1",
      itemPositions: { "CL-MP-DE": 17, "CL-HYG-DE": 5 },
      siteAware: true,
    },
    {
      code: "open_daily_sterile",
      target: "/reprocessing?section=checks&scope=sterile_storage&openToday=1",
      itemPositions: { "CL-MP-DE": 18, "CL-HYG-DE": 5 },
      siteAware: true,
    },
    {
      code: "unreleased_batches",
      target: "/reprocessing?section=batches&open=1",
      itemPositions: { "CL-MP-DE": 19, "CL-HYG-DE": 5 },
      siteAware: true,
    },
  ],
  meldewesen: [
    {
      code: "unassessed_incidents",
      target: "/incidents?view=unassessed",
      itemPositions: { "CL-MP-DE": 22 },
      siteAware: true,
    },
    {
      code: "unreported_incidents",
      target: "/incidents?view=unreported",
      itemPositions: { "CL-MP-DE": 22 },
      siteAware: true,
    },
  ],
};

/**
 * Gaps with no checklist item in typical MP lists — returned as `unmapped[]`
 * (“weitere offene Zustände”). Their views have no site filter, so they count clinic-wide.
 */
export const UNMAPPED_PREPARATION_GAPS: PreparationGapDef[] = [
  { code: "missing_constancy_cadence", target: "/constancy-cadence?section=missing", siteAware: false },
  { code: "field_safety_unmatched", target: "/field-safety?view=unmatched", siteAware: false },
  { code: "open_clarifications", target: "/clarifications", siteAware: false },
  { code: "missing_duty_overlap", target: "/duties/dguv-determination", siteAware: false },
];

export const ALL_PREPARATION_GAPS: PreparationGapDef[] = [
  ...Object.values(PREPARATION_GAPS).flat(),
  ...UNMAPPED_PREPARATION_GAPS,
];

/**
 * Which checklist item owns each mapped gap: the configured position when it
 * exists in the list and maps to the gap's section, else the first covered
 * item of that section. Gaps without an owner in this list are omitted.
 */
export function assignGapsToItems(
  checklistCode: string,
  items: ReadonlyArray<{ id: string; position: number; mapsToSection: string | null; covered: boolean }>,
): Map<string, PreparationGapDef[]> {
  const byItem = new Map<string, PreparationGapDef[]>();
  for (const [section, defs] of Object.entries(PREPARATION_GAPS)) {
    const sectionItems = items.filter((i) => i.covered && i.mapsToSection === section);
    if (sectionItems.length === 0) continue;
    for (const def of defs) {
      const position = def.itemPositions?.[checklistCode];
      const owner =
        (position != null ? sectionItems.find((i) => i.position === position) : undefined) ??
        sectionItems[0]!;
      byItem.set(owner.id, [...(byItem.get(owner.id) ?? []), def]);
    }
  }
  return byItem;
}
