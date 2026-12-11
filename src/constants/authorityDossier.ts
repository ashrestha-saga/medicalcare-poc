/** Static dossier section catalogue (v26.1 DOSSIER_SECTIONS). */

export const DOSSIER_SECTION_KEYS = [
  "deckblatt",
  "bestandsverzeichnis",
  "medizinproduktebuch",
  "nachweise",
  "einweisungen",
  "pruefungen",
  "aufbereitung",
  "meldewesen",
  "hygiene",
  "arbeitsschutz",
  "strahlenschutz",
] as const;

export type DossierSectionKey = (typeof DOSSIER_SECTION_KEYS)[number];

export const DOSSIER_SECTIONS: Record<
  DossierSectionKey,
  { labelDe: string; labelEn: string; printOrder: number }
> = {
  deckblatt: { labelDe: "Deckblatt", labelEn: "Cover", printOrder: 1 },
  bestandsverzeichnis: {
    labelDe: "Bestandsverzeichnis",
    labelEn: "Inventory",
    printOrder: 2,
  },
  medizinproduktebuch: {
    labelDe: "Medizinproduktebuch",
    labelEn: "Device book",
    printOrder: 3,
  },
  nachweise: { labelDe: "Nachweise", labelEn: "Evidence", printOrder: 4 },
  einweisungen: { labelDe: "Einweisungen", labelEn: "Instruction", printOrder: 5 },
  pruefungen: { labelDe: "Prüfungen je Gerät", labelEn: "Inspections", printOrder: 6 },
  aufbereitung: { labelDe: "Aufbereitung", labelEn: "Reprocessing", printOrder: 7 },
  meldewesen: { labelDe: "Meldewesen", labelEn: "Reporting", printOrder: 8 },
  hygiene: { labelDe: "Hygiene", labelEn: "Hygiene", printOrder: 9 },
  arbeitsschutz: {
    labelDe: "Arbeitsschutz",
    labelEn: "Occupational safety",
    printOrder: 10,
  },
  strahlenschutz: {
    labelDe: "Strahlenschutz",
    labelEn: "Radiation protection",
    printOrder: 11,
  },
};

/**
 * App routes that present each dossier section during a disclosure session.
 * A route outside every scoped section is "outside scope": still reachable,
 * but flagged in the session log.
 */
export const DOSSIER_SECTION_ROUTES: Record<DossierSectionKey, readonly string[]> = {
  deckblatt: [],
  bestandsverzeichnis: ["/devices", "/locations"],
  medizinproduktebuch: ["/devices", "/device-book"],
  nachweise: ["/devices", "/due-dates"],
  einweisungen: ["/training"],
  pruefungen: ["/due-dates", "/duties", "/constancy-cadence"],
  aufbereitung: ["/reprocessing"],
  meldewesen: ["/incidents", "/field-safety"],
  hygiene: ["/reprocessing"],
  arbeitsschutz: ["/duties/dguv-determination", "/training"],
  strahlenschutz: ["/constancy-cadence", "/radiation"],
};

/** The operator's own control page is always part of the session. */
const SESSION_ALWAYS_IN_SCOPE = ["/authority"];

function matchesRoute(pathname: string, route: string): boolean {
  return pathname === route || pathname.startsWith(`${route}/`);
}

export function isRouteInSessionScope(pathname: string, scope: readonly string[]): boolean {
  if (SESSION_ALWAYS_IN_SCOPE.some((r) => matchesRoute(pathname, r))) return true;
  return scope.some(
    (key) =>
      isDossierSectionKey(key) &&
      DOSSIER_SECTION_ROUTES[key].some((r) => matchesRoute(pathname, r)),
  );
}

export function isDossierSectionKey(value: string | null | undefined): value is DossierSectionKey {
  return Boolean(value && (DOSSIER_SECTION_KEYS as readonly string[]).includes(value));
}

export function dossierSectionLabel(key: string, locale: "de" | "en" = "en"): string {
  if (!isDossierSectionKey(key)) return key;
  return locale === "de" ? DOSSIER_SECTIONS[key].labelDe : DOSSIER_SECTIONS[key].labelEn;
}
