"use client";

import { useTranslations } from "next-intl";
import type { SettingsTabId } from "./settingsTabs";

type SettingsNavProps = {
  tabs: SettingsTabId[];
  active: SettingsTabId;
  onSelect: (id: SettingsTabId) => void;
};

const TAB_COPY: Record<SettingsTabId, { label: string; hint: string }> = {
  general: { label: "tabGeneral", hint: "tabGeneralHint" },
  account: { label: "tabAccount", hint: "tabAccountHint" },
  email: { label: "tabEmail", hint: "tabEmailHint" },
  automation: { label: "tabAutomation", hint: "tabAutomationHint" },
  shop: { label: "tabShop", hint: "tabShopHint" },
};

export function SettingsNav({ tabs, active, onSelect }: SettingsNavProps) {
  const t = useTranslations("settings");

  return (
    <nav className="p-settings__nav" aria-label={t("navAria")} role="tablist">
      {tabs.map((id) => {
        const isActive = id === active;
        const copy = TAB_COPY[id];
        return (
          <button
            key={id}
            type="button"
            role="tab"
            id={`settings-tab-${id}`}
            aria-selected={isActive}
            aria-controls={`settings-panel-${id}`}
            title={t(copy.hint)}
            tabIndex={isActive ? 0 : -1}
            className="p-settings__nav-item"
            data-active={isActive ? "1" : "0"}
            data-testid={`settings-tab-${id}`}
            onClick={() => onSelect(id)}
          >
            {t(copy.label)}
          </button>
        );
      })}
    </nav>
  );
}
