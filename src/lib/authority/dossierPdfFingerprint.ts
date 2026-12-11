export type DossierPdfFingerprint = {
  list: string;
  siteId: string | null;
  sha256: string | null;
  progress: { ready: number; gap: number; external: number; total: number };
  at: string;
};

function storageKey(list: string, siteId: string | null): string {
  return `dc:authority-pdf:${list}:${siteId ?? ""}`;
}

export function readDossierPdfFingerprint(
  list: string,
  siteId: string | null,
): DossierPdfFingerprint | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(storageKey(list, siteId));
    if (!raw) return null;
    return JSON.parse(raw) as DossierPdfFingerprint;
  } catch {
    return null;
  }
}

export function writeDossierPdfFingerprint(fp: DossierPdfFingerprint): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(storageKey(fp.list, fp.siteId), JSON.stringify(fp));
  } catch {
    /* ignore quota */
  }
}

export function isDossierPdfStale(
  list: string,
  siteId: string | null,
  progress: { ready: number; gap: number; external: number; total: number } | null | undefined,
): boolean {
  if (!progress) return false;
  const fp = readDossierPdfFingerprint(list, siteId);
  if (!fp) return false;
  return (
    fp.progress.ready !== progress.ready ||
    fp.progress.gap !== progress.gap ||
    fp.progress.external !== progress.external ||
    fp.progress.total !== progress.total
  );
}
