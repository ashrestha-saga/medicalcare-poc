"use client";

import { Loader2, X } from "lucide-react";
import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  RecordNotificationModal,
  type NotificationSubject,
} from "@/components/features/authority/RecordNotificationModal";
import type { useLocationAdminForm } from "@/components/hooks/locations/useLocationAdminForm";
import { useUserOptions } from "@/components/hooks/users/useUserOptions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { usePermissions } from "@/lib/providers/PermissionProvider";

type FormApi = ReturnType<typeof useLocationAdminForm>;

export function LocationFormModal({ form }: { form: FormApi }) {
  const isCreate = form.mode === "create";
  const t = useTranslations("pages.locations");
  const tn = useTranslations("pages.authorityNotification");
  const { checkPermission } = usePermissions();
  const canNotify = checkPermission("authority:view");
  const canMpsb = checkPermission("locations:update");
  const [notifySubject, setNotifySubject] = useState<NotificationSubject | null>(null);
  const showMpsb = !isCreate && canMpsb;
  const { users: clinicUsers, loading: usersLoading } = useUserOptions({
    roles: [],
    active: true,
    enabled: showMpsb && form.open,
  });
  const officerInList = clinicUsers.some((u) => u.name === form.mpsbPersonName);

  return (
    <>
      <Dialog
        open={form.open}
        onOpenChange={(open) => {
          if (!open && !form.busy) form.close();
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg" data-testid="location-form-dialog">
          <DialogHeader>
            <DialogTitle>{isCreate ? t("formCreateTitle") : t("formEditTitle")}</DialogTitle>
            <DialogDescription>{t("formDescription")}</DialogDescription>
          </DialogHeader>

          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              void form.submit();
            }}
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-2">
                <Label htmlFor="location-code">{t("identifier")}</Label>
                <Input
                  id="location-code"
                  value={form.code}
                  onChange={(e) => form.setCode(e.target.value)}
                  disabled={form.busy}
                  placeholder={t("codePlaceholder")}
                  data-testid="location-code"
                />
                {form.fieldErrors.code && (
                  <p className="text-xs text-destructive">{form.fieldErrors.code}</p>
                )}
              </div>
              <div className="grid gap-2">
                <Label htmlFor="location-name" required>
                  {t("designation")}
                </Label>
                <Input
                  id="location-name"
                  value={form.name}
                  onChange={(e) => form.setName(e.target.value)}
                  disabled={form.busy}
                  placeholder={t("namePlaceholder")}
                  data-testid="location-name"
                />
                {form.fieldErrors.name && (
                  <p className="text-xs text-destructive">{form.fieldErrors.name}</p>
                )}
              </div>
            </div>

            <div className="grid gap-2">
              <Label htmlFor="location-address">{t("address")}</Label>
              <Input
                id="location-address"
                value={form.address}
                onChange={(e) => form.setAddress(e.target.value)}
                disabled={form.busy}
                data-testid="location-address"
              />
              {form.fieldErrors.address && (
                <p className="text-xs text-destructive">{form.fieldErrors.address}</p>
              )}
            </div>

            <div className="grid gap-2">
              <Label htmlFor="location-delivery">{t("deliveryAddress")}</Label>
              <Input
                id="location-delivery"
                value={form.deliveryAddress}
                onChange={(e) => form.setDeliveryAddress(e.target.value)}
                disabled={form.busy}
                data-testid="location-delivery"
              />
              <p className="text-xs text-muted-foreground">{t("deliveryHint")}</p>
              {form.fieldErrors.deliveryAddress && (
                <p className="text-xs text-destructive">{form.fieldErrors.deliveryAddress}</p>
              )}
            </div>

            <div className="grid gap-2">
              <Label>{t("areas")}</Label>
              <div className="flex flex-wrap gap-1.5">
                {form.areaNames.map((area) => (
                  <Badge key={area} variant="secondary" className="gap-1 pr-1 font-normal">
                    {area}
                    <button
                      type="button"
                      className="rounded-sm p-0.5 hover:bg-muted"
                      onClick={() => form.removeArea(area)}
                      disabled={form.busy}
                      aria-label={t("removeArea", { name: area })}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </Badge>
                ))}
                {!form.areaNames.length && (
                  <span className="text-xs text-muted-foreground">{t("noAreas")}</span>
                )}
              </div>
              <div className="flex gap-2">
                <Input
                  value={form.areaDraft}
                  onChange={(e) => form.setAreaDraft(e.target.value)}
                  disabled={form.busy}
                  placeholder={t("areaPlaceholder")}
                  data-testid="location-area-draft"
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      form.addArea();
                    }
                  }}
                />
                <Button type="button" variant="outline" disabled={form.busy} onClick={form.addArea}>
                  {t("addArea")}
                </Button>
              </div>
            </div>

            {showMpsb ? (
              <section
                className="grid gap-3 rounded-md border border-border p-3"
                data-testid="location-mpsb-section"
              >
                <div>
                  <p className="text-sm font-semibold">{t("mpsbSectionTitle")}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">{t("mpsbSectionHint")}</p>
                </div>

                {form.detailLoading ? (
                  <p className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    {t("mpsbLoading")}
                  </p>
                ) : null}

                <div className="grid gap-2 sm:grid-cols-2">
                  <div className="grid gap-2">
                    <Label>{t("headcount")}</Label>
                    <p
                      className="rounded-md border border-border bg-muted/40 px-3 py-2 text-sm"
                      data-testid="location-headcount"
                    >
                      {form.headcount != null ? form.headcount : t("headcountUnknown")}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {t("headcountReadOnlyHint", { threshold: form.mpsbThreshold })}
                    </p>
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="location-mpsb-name">{t("mpsbPerson")}</Label>
                    <select
                      id="location-mpsb-name"
                      className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-50"
                      value={form.mpsbPersonName}
                      disabled={form.busy || form.detailLoading || usersLoading}
                      data-testid="location-mpsb-name"
                      onChange={(e) => {
                        const name = e.target.value;
                        if (!name) {
                          form.selectOfficer(null);
                          return;
                        }
                        const user = clinicUsers.find((u) => u.name === name);
                        form.selectOfficer(user ?? { name, email: "" });
                      }}
                    >
                      <option value="">{t("mpsbPersonNone")}</option>
                      {!officerInList && form.mpsbPersonName ? (
                        <option value={form.mpsbPersonName}>
                          {form.mpsbPersonName} ({t("mpsbPersonCurrent")})
                        </option>
                      ) : null}
                      {clinicUsers.map((u) => (
                        <option key={u.id} value={u.name}>
                          {u.name}
                          {u.email ? ` (${u.email})` : ""}
                          {u.role === "security_officer" ? ` · ${t("mpsbRoleOfficer")}` : ""}
                        </option>
                      ))}
                    </select>
                    {form.fieldErrors.personName || form.fieldErrors["mpsb.personName"] ? (
                      <p className="text-xs text-destructive">
                        {form.fieldErrors.personName ?? form.fieldErrors["mpsb.personName"]}
                      </p>
                    ) : (
                      <p className="text-xs text-muted-foreground">{t("mpsbPersonHint")}</p>
                    )}
                  </div>
                </div>

                <div className="grid gap-2">
                  <Label htmlFor="location-mpsb-email">{t("mpsbEmail")}</Label>
                  <Input
                    id="location-mpsb-email"
                    type="email"
                    value={form.mpsbEmail}
                    onChange={(e) => form.setMpsbEmail(e.target.value)}
                    disabled={form.busy || form.detailLoading}
                    data-testid="location-mpsb-email"
                  />
                </div>

                <div className="grid gap-2 sm:grid-cols-2">
                  <div className="grid gap-2">
                    <Label htmlFor="location-mpsb-from">{t("mpsbFrom")}</Label>
                    <Input
                      id="location-mpsb-from"
                      type="date"
                      value={form.mpsbFrom}
                      onChange={(e) => form.setMpsbFrom(e.target.value)}
                      disabled={form.busy || form.detailLoading}
                      data-testid="location-mpsb-from"
                    />
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="location-mpsb-to">{t("mpsbTo")}</Label>
                    <Input
                      id="location-mpsb-to"
                      type="date"
                      value={form.mpsbTo}
                      onChange={(e) => form.setMpsbTo(e.target.value)}
                      disabled={form.busy || form.detailLoading}
                      data-testid="location-mpsb-to"
                    />
                  </div>
                </div>

                <div className="grid gap-2">
                  <Label htmlFor="location-mpsb-doc">{t("mpsbDocument")}</Label>
                  <Input
                    id="location-mpsb-doc"
                    value={form.mpsbDocumentRef}
                    onChange={(e) => form.setMpsbDocumentRef(e.target.value)}
                    disabled={form.busy || form.detailLoading}
                    data-testid="location-mpsb-doc"
                  />
                </div>

                {form.mpsbPublishedAt ? (
                  <p className="text-xs text-muted-foreground" data-testid="location-mpsb-published">
                    {t("mpsbPublishedOn", { date: form.mpsbPublishedAt })}
                  </p>
                ) : form.mpsbRequired ? (
                  <p className="text-xs text-amber-700 dark:text-amber-400" data-testid="location-mpsb-required">
                    {t("mpsbRequiredWarn", { threshold: form.mpsbThreshold })}
                  </p>
                ) : null}

                <label className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={form.publishMpsb}
                    disabled={
                      form.busy ||
                      form.detailLoading ||
                      !form.mpsbPersonName.trim() ||
                      Boolean(form.mpsbPublishedAt)
                    }
                    onChange={(e) => form.setPublishMpsb(e.target.checked)}
                    data-testid="location-mpsb-publish"
                  />
                  <span>
                    <span className="font-medium">{t("mpsbPublish")}</span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      {form.mpsbPublishedAt ? t("mpsbAlreadyPublished") : t("mpsbPublishHint")}
                    </span>
                  </span>
                </label>
              </section>
            ) : null}

            <DialogFooter className="pt-2">
              {!isCreate && canNotify && form.editing?.id ? (
                <Button
                  type="button"
                  variant="outline"
                  disabled={form.busy}
                  className="mr-auto"
                  data-testid="location-record-notification"
                  onClick={() =>
                    setNotifySubject({
                      type: "site",
                      id: form.editing!.id,
                      defaultSubject: `Notification · ${form.editing!.name}`,
                    })
                  }
                >
                  {tn("record")}
                </Button>
              ) : null}
              <Button type="button" variant="outline" disabled={form.busy} onClick={form.close}>
                {t("cancel")}
              </Button>
              <Button
                type="submit"
                disabled={form.busy || form.detailLoading}
                data-testid="location-form-submit"
              >
                {form.busy && <Loader2 className="h-4 w-4 animate-spin" />}
                {isCreate ? t("create") : t("save")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <RecordNotificationModal
        open={!!notifySubject}
        onOpenChange={(o) => !o && setNotifySubject(null)}
        subject={notifySubject}
      />
    </>
  );
}
