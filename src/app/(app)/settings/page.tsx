import { Suspense } from "react";
import { SettingsScreen } from "@/components/features/settings/SettingsScreen";

/** /settings — clinic settings (settings:view). */
export default function SettingsPage() {
  return (
    <Suspense fallback={null}>
      <SettingsScreen />
    </Suspense>
  );
}
