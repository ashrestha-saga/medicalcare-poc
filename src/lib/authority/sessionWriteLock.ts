import { toast } from "@/store/toastStore";

/** Shared client toast when a mutation is blocked during a disclosure session. */
export function toastSessionWriteLocked(): void {
  const lang = typeof document !== "undefined" ? document.documentElement.lang : "";
  toast.error(
    lang.startsWith("de")
      ? "Während der Behördensitzung wird nur gezeigt – Änderungen sind bis zum Schließen der Sitzung gesperrt."
      : "Show only during the authority session — changes are locked until the session is closed.",
  );
}
