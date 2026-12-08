"use client";

import { useCallback, useMemo } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useSessionStore } from "@/store/sessionStore";
import { usePermissions } from "@/lib/providers/PermissionProvider";
import { ListPageShell } from "@/components/features/shared/ListPageShell";
import { LanguagePanel } from "./LanguagePanel";
import { ThemeAppearancePanel } from "./ThemeAppearancePanel";
import { SmtpSettingsPanel } from "./SmtpSettingsPanel";
import { DispatchChannelsPanel } from "./DispatchChannelsPanel";
import { DueDateAutoAssignPanel } from "./DueDateAutoAssignPanel";
import { ShopSettingsPanel } from "./ShopSettingsPanel";
import { SettingsNav } from "./SettingsNav";
import { isSettingsTabId, type SettingsTabId } from "./settingsTabs";

const DEFAULT_TAB: SettingsTabId = "general";

export function SettingsScreen() {
  const t = useTranslations("settings");
  const tRoles = useTranslations("roles");
  const user = useSessionStore((s) => s.user);
  const { checkPermission } = usePermissions();
  const canSecurity = checkPermission("account:security");
  const roleKey = user?.role;
  const roleText = roleKey ? tRoles(roleKey) : "—";
  const description = [user?.name, roleText].filter(Boolean).join(" · ");

  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const availableTabs = useMemo((): SettingsTabId[] => {
    const tabs: SettingsTabId[] = ["general"];
    if (canSecurity) tabs.push("account");
    tabs.push("email", "automation", "shop");
    return tabs;
  }, [canSecurity]);

  const activeTab = useMemo((): SettingsTabId => {
    const raw = searchParams.get("tab");
    if (isSettingsTabId(raw) && availableTabs.includes(raw)) return raw;
    return DEFAULT_TAB;
  }, [searchParams, availableTabs]);

  const selectTab = useCallback(
    (id: SettingsTabId) => {
      if (id === activeTab) return;
      const next = new URLSearchParams(searchParams.toString());
      if (id === DEFAULT_TAB) next.delete("tab");
      else next.set("tab", id);
      const qs = next.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [activeTab, pathname, router, searchParams],
  );

  return (
    <div className="p-work" data-testid="settings-page">
      <main className="p-main">
        <ListPageShell title={t("title")} description={description} testId="settings-screen">
          <div className="p-settings p-settings--framed">
            <div className="p-settings__layout">
              <SettingsNav tabs={availableTabs} active={activeTab} onSelect={selectTab} />

              <div
                className="p-settings__content"
                role="tabpanel"
                id={`settings-panel-${activeTab}`}
                aria-labelledby={`settings-tab-${activeTab}`}
                data-testid={`settings-panel-${activeTab}`}
              >
                {activeTab === "general" ? (
                  <>
                    <LanguagePanel />
                    <ThemeAppearancePanel />
                  </>
                ) : null}

                {activeTab === "account" ? (
                  <section className="p-settings__panel" data-testid="settings-security-panel">
                    <p className="p-sec-title">{t("securityTitle")}</p>
                    <p className="p-settings__intro">{t("securityIntro")}</p>
                    <div className="p-settings__actions">
                      <Link href="/security" className="p-cta" data-testid="settings-security-link">
                        {t("securityOpen")}
                      </Link>
                    </div>
                  </section>
                ) : null}

                {activeTab === "email" ? (
                  <>
                    <SmtpSettingsPanel />
                    <DispatchChannelsPanel />
                  </>
                ) : null}

                {activeTab === "automation" ? <DueDateAutoAssignPanel /> : null}

                {activeTab === "shop" ? <ShopSettingsPanel /> : null}
              </div>
            </div>
          </div>
        </ListPageShell>
      </main>
    </div>
  );
}
