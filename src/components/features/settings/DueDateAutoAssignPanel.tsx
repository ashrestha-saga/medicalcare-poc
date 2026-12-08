"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { api, ApiError } from "@/lib/http/apiClient";
import { usePermissions } from "@/lib/providers/PermissionProvider";
import { toast } from "@/store/toastStore";
import { Spinner } from "@/components/ui/Loading";
import type { DueDateAutoAssignSettingsDTO } from "@/services/settings/dueDateAutoAssignSettingsService";

export function DueDateAutoAssignPanel() {
  const t = useTranslations("settings");
  const { checkPermission } = usePermissions();
  const canView = checkPermission("settings:view");

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [settings, setSettings] = useState<DueDateAutoAssignSettingsDTO | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [horizonDays, setHorizonDays] = useState("7");
  const [defaultExecutorOrgId, setDefaultExecutorOrgId] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api<{ settings: DueDateAutoAssignSettingsDTO }>(
        "/api/settings/due-date-auto-assign",
      );
      setSettings(res.settings);
      setEnabled(res.settings.enabled);
      setHorizonDays(String(res.settings.horizonDays));
      setDefaultExecutorOrgId(res.settings.defaultExecutorOrgId ?? "");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("autoAssignLoadFailed"));
      setSettings(null);
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    if (canView) void load();
  }, [canView, load]);

  const save = useCallback(async () => {
    if (!settings?.canManage) return;
    const horizon = Number(horizonDays);
    if (!Number.isFinite(horizon) || horizon < 0 || horizon > 90) {
      toast.error(t("autoAssignHorizonInvalid"));
      return;
    }
    if (enabled && settings.executors.length > 1 && !defaultExecutorOrgId) {
      toast.error(t("autoAssignPartnerRequired"));
      return;
    }
    setBusy(true);
    try {
      const res = await api<{ settings: DueDateAutoAssignSettingsDTO }>(
        "/api/settings/due-date-auto-assign",
        {
          method: "PATCH",
          body: JSON.stringify({
            enabled,
            horizonDays: Math.floor(horizon),
            defaultExecutorOrgId: defaultExecutorOrgId || null,
          }),
        },
      );
      setSettings(res.settings);
      setEnabled(res.settings.enabled);
      setHorizonDays(String(res.settings.horizonDays));
      setDefaultExecutorOrgId(res.settings.defaultExecutorOrgId ?? "");
      toast.success(t("autoAssignSaved"));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("autoAssignSaveFailed"));
    } finally {
      setBusy(false);
    }
  }, [settings, enabled, horizonDays, defaultExecutorOrgId, t]);

  if (!canView) return null;

  const canEdit = Boolean(settings?.canManage);
  const multiPartner = (settings?.executors.length ?? 0) > 1;
  const showPartnerWarning =
    enabled && multiPartner && !defaultExecutorOrgId && (settings?.executors.length ?? 0) > 0;

  return (
    <section className="p-settings__panel" data-testid="due-date-auto-assign-panel">
      <p className="p-sec-title">{t("autoAssignTitle")}</p>
      <p className="p-settings__intro">{t("autoAssignIntro")}</p>

      {loading || !settings ? (
        <div className="p-wait p-settings__loading">
          <Spinner />
        </div>
      ) : (
        <div className="p-settings__form space-y-4">
          <label className="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={enabled}
              disabled={!canEdit || busy}
              onChange={(e) => setEnabled(e.target.checked)}
              data-testid="auto-assign-enabled"
            />
            <span>
              <span className="font-medium">{t("autoAssignEnable")}</span>
              <span className="mt-0.5 block text-muted-foreground">{t("autoAssignEnableHint")}</span>
            </span>
          </label>

          <label className="block text-sm">
            <span className="font-medium">{t("autoAssignHorizon")}</span>
            <input
              type="number"
              min={0}
              max={90}
              className="mt-1 w-full max-w-[8rem] rounded border border-border bg-background px-2 py-1.5"
              value={horizonDays}
              disabled={!canEdit || busy}
              onChange={(e) => setHorizonDays(e.target.value)}
              data-testid="auto-assign-horizon"
            />
            <span className="mt-1 block text-xs text-muted-foreground">{t("autoAssignHorizonHint")}</span>
          </label>

          <label className="block text-sm">
            <span className="font-medium">{t("autoAssignPartner")}</span>
            {settings.executors.length === 0 ? (
              <p className="mt-1 text-muted-foreground">{t("autoAssignNoPartners")}</p>
            ) : (
              <select
                className="mt-1 w-full max-w-md rounded border border-border bg-background px-2 py-1.5"
                value={defaultExecutorOrgId}
                disabled={!canEdit || busy}
                onChange={(e) => setDefaultExecutorOrgId(e.target.value)}
                data-testid="auto-assign-partner"
              >
                <option value="">{t("autoAssignPartnerNone")}</option>
                {settings.executors.map((ex) => (
                  <option key={ex.id} value={ex.id}>
                    {ex.name} ({ex.code})
                  </option>
                ))}
              </select>
            )}
            <span className="mt-1 block text-xs text-muted-foreground">{t("autoAssignPartnerHint")}</span>
          </label>

          {showPartnerWarning ? (
            <p className="text-sm text-amber-700 dark:text-amber-400" data-testid="auto-assign-partner-warn">
              {t("autoAssignPartnerWarn")}
            </p>
          ) : null}

          <p className="text-xs text-muted-foreground">{t("autoAssignCronHint")}</p>

          {!canEdit ? (
            <p className="p-settings__hint">{t("autoAssignAskSuperadmin")}</p>
          ) : (
            <div className="p-settings__actions">
              <button
                type="button"
                className="p-cta"
                disabled={busy}
                onClick={() => void save()}
                data-testid="auto-assign-save"
              >
                {busy ? t("autoAssignSaving") : t("autoAssignSave")}
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
