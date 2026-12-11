"use client";

import {
  createContext,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { dossierSectionLabel, isRouteInSessionScope } from "@/constants/authorityDossier";
import type { DisclosureCloseSummaryDTO, DisclosureSessionDTO } from "@/interfaces";
import { api, ApiError, DISCLOSURE_LOCKED_EVENT } from "@/lib/http/apiClient";
import { usePermissions } from "@/lib/providers/PermissionProvider";
import { toast } from "@/store/toastStore";

const POLL_MS = 60_000;
const CLOCK_MS = 30_000;

interface DisclosureSessionContextValue {
  active: DisclosureSessionDTO | null;
  /** True while a disclosure session is open — clinic writes should be blocked in the UI. */
  writeLocked: boolean;
  shownCount: number;
  canManage: boolean;
  /** Re-read the active session (after opening one, or on lock events). */
  refresh: () => Promise<void>;
  close: () => Promise<DisclosureCloseSummaryDTO | null>;
  /** Summary of the session closed last — survives navigation to the Authority page. */
  lastSummary: DisclosureCloseSummaryDTO | null;
  clearSummary: () => void;
  isInScope: (pathname: string) => boolean;
  /** Navigate, asking first when the target lies outside the session scope. */
  navigate: (href: string) => void;
}

const DisclosureSessionContext = createContext<DisclosureSessionContextValue | null>(null);

const INACTIVE: DisclosureSessionContextValue = {
  active: null,
  writeLocked: false,
  shownCount: 0,
  canManage: false,
  refresh: async () => undefined,
  close: async () => null,
  lastSummary: null,
  clearSummary: () => undefined,
  isInScope: () => true,
  navigate: () => undefined,
};

export function useDisclosureSession(): DisclosureSessionContextValue {
  return useContext(DisclosureSessionContext) ?? INACTIVE;
}

function pathOf(href: string): string {
  return href.split(/[?#]/)[0] ?? href;
}

export function DisclosureSessionProvider({ children }: { children: ReactNode }) {
  const t = useTranslations("pages.authority.globalSession");
  const router = useRouter();
  const { checkPermission, permissionsLoading } = usePermissions();
  const canView = checkPermission("authority:view");
  const canManage = checkPermission("authority:manage");

  const [loadedActive, setActive] = useState<DisclosureSessionDTO | null>(null);
  const active = canView ? loadedActive : null;
  const [shownCount, setShownCount] = useState(0);
  const [lastSummary, setLastSummary] = useState<DisclosureCloseSummaryDTO | null>(null);
  const [pendingHref, setPendingHref] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!canView) return;
    try {
      const res = await api<{ sessions: DisclosureSessionDTO[] }>("/api/authority/disclosure");
      const next = res.sessions.find((s) => s.active) ?? null;
      setActive(next);
      setShownCount(next?.disclosedCount ?? 0);
    } catch {
      /* keep last known state; the server lock stays authoritative */
    }
  }, [canView]);

  useEffect(() => {
    if (permissionsLoading) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional fetch lifecycle
    void refresh();
    const id = window.setInterval(() => void refresh(), POLL_MS);
    const onFocus = () => void refresh();
    const onLocked = () => void refresh();
    window.addEventListener("focus", onFocus);
    window.addEventListener(DISCLOSURE_LOCKED_EVENT, onLocked);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener(DISCLOSURE_LOCKED_EVENT, onLocked);
    };
  }, [permissionsLoading, refresh]);

  // Auto-close at expiry is lazy on the server; re-read right after the deadline.
  useEffect(() => {
    if (!active) return;
    const ms = new Date(active.expiresAt).getTime() - Date.now();
    const id = window.setTimeout(() => void refresh(), Math.max(ms, 0) + 1_000);
    return () => window.clearTimeout(id);
  }, [active, refresh]);

  useEffect(() => {
    document.body.dataset.sitzung = active ? "1" : "0";
    return () => {
      delete document.body.dataset.sitzung;
    };
  }, [active]);

  const close = useCallback(async () => {
    if (!active) return null;
    try {
      const summary = await api<DisclosureCloseSummaryDTO>(
        `/api/authority/disclosure/${active.id}/close`,
        { method: "POST", body: "{}" },
      );
      setLastSummary(summary);
      setActive(null);
      setShownCount(0);
      toast.success(t("closed"));
      return summary;
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("closeFailed"));
      await refresh();
      return null;
    }
  }, [active, refresh, t]);

  const isInScope = useCallback(
    (pathname: string) => !active || isRouteInSessionScope(pathname, active.scope),
    [active],
  );

  const navigate = useCallback(
    (href: string) => {
      if (isInScope(pathOf(href))) router.push(href);
      else setPendingHref(href);
    },
    [isInScope, router],
  );

  const onShown = useCallback(() => setShownCount((n) => n + 1), []);

  const writeLocked = Boolean(active);
  const value = useMemo<DisclosureSessionContextValue>(
    () => ({
      active,
      writeLocked,
      shownCount,
      canManage,
      refresh,
      close,
      lastSummary,
      clearSummary: () => setLastSummary(null),
      isInScope,
      navigate,
    }),
    [active, writeLocked, shownCount, canManage, refresh, close, lastSummary, isInScope, navigate],
  );

  return (
    <DisclosureSessionContext.Provider value={value}>
      {active ? (
        <Suspense fallback={null}>
          <DisclosureViewLogger session={active} onShown={onShown} />
        </Suspense>
      ) : null}
      {children}
      <Dialog open={pendingHref != null} onOpenChange={(o) => !o && setPendingHref(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("outOfScopeTitle")}</DialogTitle>
            <DialogDescription>{t("outOfScopeHint")}</DialogDescription>
          </DialogHeader>
          <DialogFooter data-session-allow="">
            <Button type="button" variant="ghost" onClick={() => setPendingHref(null)}>
              {t("stay")}
            </Button>
            <Button
              type="button"
              variant="outline"
              data-testid="session-out-of-scope-continue"
              onClick={() => {
                const href = pendingHref;
                setPendingHref(null);
                if (href) router.push(href);
              }}
            >
              {t("showAnyway")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </DisclosureSessionContext.Provider>
  );
}

/** Writes every view opened during the session into the "Gezeigt" protocol. */
function DisclosureViewLogger({
  session,
  onShown,
}: {
  session: DisclosureSessionDTO;
  onShown: () => void;
}) {
  const t = useTranslations("pages.authority.globalSession");
  const tNav = useTranslations("nav");
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { permissionData } = usePermissions();
  const lastLogged = useRef<string | null>(null);
  const search = searchParams.toString();

  useEffect(() => {
    const key = `${session.id}|${pathname}?${search}`;
    if (lastLogged.current === key) return;
    lastLogged.current = key;

    const menu = permissionData?.menu ?? [];
    const item = menu
      .filter((m) => pathname === m.href || pathname.startsWith(`${m.href}/`))
      .sort((a, b) => b.href.length - a.href.length)[0];
    const viewName = item ? tNav(item.id as "inventory") : pathname;
    const inScope = isRouteInSessionScope(pathname, session.scope);
    const deviceId =
      (pathname.startsWith("/devices") ? searchParams.get("id") : null) ??
      (pathname.startsWith("/device-book") ? searchParams.get("device") : null);
    const path = search ? `${pathname}?${search}` : pathname;
    const label = inScope ? `${viewName} · ${path}` : `${viewName} · ${path} · ${t("outsideScopeTag")}`;

    void api<{ duplicate?: boolean }>(`/api/authority/sessions/${session.id}/disclosed`, {
      method: "POST",
      body: JSON.stringify({
        resource: deviceId ? "DeviceInstance" : "View",
        resourceId: deviceId ?? path,
        label,
      }),
    })
      .then((res) => {
        if (!res?.duplicate) onShown();
      })
      .catch(() => {
        /* non-blocking protocol */
      });
  }, [session.id, session.scope, pathname, search, searchParams, permissionData, tNav, t, onShown]);

  return null;
}

function remaining(expiresAt: string): { hours: number; minutes: number } {
  const ms = Math.max(new Date(expiresAt).getTime() - Date.now(), 0);
  return { hours: Math.floor(ms / 3_600_000), minutes: Math.floor((ms % 3_600_000) / 60_000) };
}

/** "Sitzung läuft" — on top of every view while a session is open. */
export function GlobalSessionBanner() {
  const t = useTranslations("pages.authority.globalSession");
  const locale = useLocale();
  const dossierLocale = locale.startsWith("de") ? "de" : "en";
  const pathname = usePathname();
  const router = useRouter();
  const { active, shownCount, canManage, close, isInScope } = useDisclosureSession();
  const [, setTick] = useState(0);
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => setTick((n) => n + 1), CLOCK_MS);
    return () => window.clearInterval(id);
  }, [active]);

  if (!active) return null;

  const rem = remaining(active.expiresAt);
  const scopeLabels = active.scope.map((k) => dossierSectionLabel(k, dossierLocale)).join(", ");
  const outOfScope = !isInScope(pathname);

  return (
    <div
      role="status"
      className="border-b border-amber-500/40 bg-amber-500/10 px-4 py-2 text-xs text-amber-950 dark:text-amber-50"
      data-testid="global-session-banner"
      data-session-allow=""
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-medium">
          {t("running", {
            audience: active.audience,
            inspector: active.inspectorName?.trim()
              ? ` · ${active.inspectorName.trim()}`
              : "",
            site: active.siteName ? ` · ${active.siteName}` : "",
            since: active.openedAt.slice(11, 16),
            hours: rem.hours,
            minutes: rem.minutes,
          })}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-md border border-amber-500/30 bg-background/40 px-2 py-0.5">
            {t("shown", { count: shownCount })}
          </span>
          <Link
            href="/authority?tab=sitzungen"
            className="rounded-md border border-amber-500/30 px-2 py-0.5 underline-offset-2 hover:underline"
          >
            {t("toInspection")}
          </Link>
          {canManage ? (
            <Button
              type="button"
              size="sm"
              disabled={closing}
              data-testid="global-session-close"
              onClick={async () => {
                setClosing(true);
                const summary = await close();
                setClosing(false);
                if (summary) router.push("/authority?tab=sitzungen");
              }}
            >
              {t("close")}
            </Button>
          ) : null}
        </div>
      </div>
      <p className="mt-1 text-[11px] opacity-90">
        {t("lockHint")}
        {scopeLabels ? ` · ${t("scope", { scope: scopeLabels })}` : null}
      </p>
      {outOfScope ? (
        <p className="mt-1 text-[11px] font-medium text-destructive" data-testid="session-out-of-scope">
          {t("outOfScopeHere")}
        </p>
      ) : null}
    </div>
  );
}
