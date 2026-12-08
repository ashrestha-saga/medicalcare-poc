export const SETTINGS_TAB_IDS = [
  "general",
  "account",
  "email",
  "automation",
  "shop",
] as const;

export type SettingsTabId = (typeof SETTINGS_TAB_IDS)[number];

export function isSettingsTabId(value: string | null | undefined): value is SettingsTabId {
  return !!value && (SETTINGS_TAB_IDS as readonly string[]).includes(value);
}
