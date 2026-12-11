/** Last checklist + site used on Authority — drives the Begehung nav badge. */
export const AUTHORITY_NAV_PREF_KEY = "dc:authority-nav";

export type AuthorityNavPreference = {
  list: string;
  siteId: string | null;
};

export function readAuthorityNavPreference(): AuthorityNavPreference | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(AUTHORITY_NAV_PREF_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AuthorityNavPreference>;
    if (!parsed.list || typeof parsed.list !== "string") return null;
    return {
      list: parsed.list,
      siteId: typeof parsed.siteId === "string" && parsed.siteId ? parsed.siteId : null,
    };
  } catch {
    return null;
  }
}

export function writeAuthorityNavPreference(pref: AuthorityNavPreference): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      AUTHORITY_NAV_PREF_KEY,
      JSON.stringify({
        list: pref.list,
        siteId: pref.siteId || null,
      }),
    );
  } catch {
    /* private mode / quota — badge falls back to CL-MP-DE */
  }
}

export function authorityNavCountsQuery(pref: AuthorityNavPreference | null): string {
  const list = pref?.list?.trim() || "CL-MP-DE";
  const params = new URLSearchParams();
  params.set("list", list);
  if (pref?.siteId) params.set("site", pref.siteId);
  return `?${params.toString()}`;
}
