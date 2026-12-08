"use client";

import { useCallback, useState } from "react";
import type { SiteDTO } from "@/interfaces";
import { api, ApiError } from "@/lib/http/apiClient";
import { createSiteSchema, updateSiteSchema } from "@/schemas/site";
import { zodFieldErrors } from "@/schemas/formErrors";
import { invalidateSites } from "@/components/hooks/location/useSites";
import { toast } from "@/store/toastStore";
import { MPSB_HEADCOUNT_THRESHOLD } from "@/constants/mpsb";

export type LocationFormMode = "create" | "edit";

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function useLocationAdminForm(onSaved: () => void) {
  const [mode, setMode] = useState<LocationFormMode>("create");
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<SiteDTO | null>(null);
  const [busy, setBusy] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [address, setAddress] = useState("");
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [areaNames, setAreaNames] = useState<string[]>([]);
  const [areaDraft, setAreaDraft] = useState("");

  /** Read-only from SiteHeadcount — not editable in this form. */
  const [headcount, setHeadcount] = useState<number | null>(null);
  const [mpsbPersonName, setMpsbPersonName] = useState("");
  const [mpsbEmail, setMpsbEmail] = useState("");
  const [mpsbFrom, setMpsbFrom] = useState("");
  const [mpsbTo, setMpsbTo] = useState("");
  const [mpsbDocumentRef, setMpsbDocumentRef] = useState("");
  const [mpsbPublishedAt, setMpsbPublishedAt] = useState<string | null>(null);
  const [publishMpsb, setPublishMpsb] = useState(false);

  const resetMpsb = useCallback(() => {
    setHeadcount(null);
    setMpsbPersonName("");
    setMpsbEmail("");
    setMpsbFrom(todayIso());
    setMpsbTo("");
    setMpsbDocumentRef("");
    setMpsbPublishedAt(null);
    setPublishMpsb(false);
  }, []);

  const applyMpsbFromSite = useCallback((site: SiteDTO) => {
    setHeadcount(site.headcount ?? null);
    setMpsbPersonName(site.mpsb?.personName ?? "");
    setMpsbEmail(site.mpsb?.functionalEmail ?? "");
    setMpsbFrom(site.mpsb?.appointedFrom ?? todayIso());
    setMpsbTo(site.mpsb?.appointedTo ?? "");
    setMpsbDocumentRef(site.mpsb?.documentRef ?? "");
    setMpsbPublishedAt(site.mpsb?.publishedAt ?? null);
    setPublishMpsb(false);
  }, []);

  const close = useCallback(() => {
    setOpen(false);
    setEditing(null);
    setFieldErrors({});
    setBusy(false);
    setDetailLoading(false);
    setAreaDraft("");
    resetMpsb();
  }, [resetMpsb]);

  const openCreate = useCallback(() => {
    setMode("create");
    setEditing(null);
    setName("");
    setCode("");
    setAddress("");
    setDeliveryAddress("");
    setAreaNames([]);
    setAreaDraft("");
    setFieldErrors({});
    resetMpsb();
    setOpen(true);
  }, [resetMpsb]);

  const openEdit = useCallback(
    async (site: SiteDTO) => {
      setMode("edit");
      setEditing(site);
      setName(site.name);
      setCode(site.code ?? "");
      setAddress(site.address ?? "");
      setDeliveryAddress(site.deliveryAddress ?? "");
      setAreaNames(site.areas.map((a) => a.name));
      setAreaDraft("");
      setFieldErrors({});
      applyMpsbFromSite(site);
      setOpen(true);
      setDetailLoading(true);
      try {
        const res = await api<{ site: SiteDTO }>(`/api/sites/${site.id}`);
        setEditing(res.site);
        setName(res.site.name);
        setCode(res.site.code ?? "");
        setAddress(res.site.address ?? "");
        setDeliveryAddress(res.site.deliveryAddress ?? "");
        setAreaNames(res.site.areas.map((a) => a.name));
        applyMpsbFromSite(res.site);
      } catch (err) {
        toast.error(err instanceof ApiError ? err.message : "Could not load location details.");
      } finally {
        setDetailLoading(false);
      }
    },
    [applyMpsbFromSite],
  );

  const addArea = useCallback(() => {
    const next = areaDraft.trim();
    if (!next) return;
    setAreaNames((prev) => (prev.some((n) => n.toLowerCase() === next.toLowerCase()) ? prev : [...prev, next]));
    setAreaDraft("");
  }, [areaDraft]);

  const removeArea = useCallback((nameToRemove: string) => {
    setAreaNames((prev) => prev.filter((n) => n !== nameToRemove));
  }, []);

  const mpsbRequired =
    headcount != null && Number.isFinite(headcount) && headcount > MPSB_HEADCOUNT_THRESHOLD;

  const selectOfficer = useCallback((user: { name: string; email: string } | null) => {
    if (!user) {
      setMpsbPersonName("");
      return;
    }
    setMpsbPersonName(user.name);
    setMpsbEmail((prev) => prev.trim() || user.email || "");
  }, []);

  const submit = useCallback(async () => {
    setBusy(true);
    setFieldErrors({});
    try {
      const payload = {
        name,
        code: code.trim() || null,
        address: address.trim() || null,
        deliveryAddress: deliveryAddress.trim() || null,
        areaNames,
      };
      if (mode === "create") {
        const parsed = createSiteSchema.safeParse(payload);
        if (!parsed.success) {
          setFieldErrors(zodFieldErrors(parsed.error));
          return;
        }
        await api("/api/sites", { method: "POST", body: JSON.stringify(parsed.data) });
        toast.success("Location created.");
      } else if (editing) {
        const mpsbPayload = {
          personName: mpsbPersonName.trim() || null,
          functionalEmail: mpsbEmail.trim() || null,
          appointedFrom: mpsbFrom.trim() || null,
          appointedTo: mpsbTo.trim() || null,
          documentRef: mpsbDocumentRef.trim() || null,
          publish: publishMpsb || undefined,
        };
        const parsed = updateSiteSchema.safeParse({ ...payload, mpsb: mpsbPayload });
        if (!parsed.success) {
          setFieldErrors(zodFieldErrors(parsed.error));
          return;
        }
        await api(`/api/sites/${editing.id}`, {
          method: "PATCH",
          body: JSON.stringify(parsed.data),
        });
        toast.success(publishMpsb ? "Location updated — MPSB published." : "Location updated.");
      }
      invalidateSites();
      close();
      onSaved();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Save failed.");
    } finally {
      setBusy(false);
    }
  }, [
    mode,
    name,
    code,
    address,
    deliveryAddress,
    areaNames,
    editing,
    mpsbPersonName,
    mpsbEmail,
    mpsbFrom,
    mpsbTo,
    mpsbDocumentRef,
    publishMpsb,
    close,
    onSaved,
  ]);

  return {
    open,
    mode,
    editing,
    busy,
    detailLoading,
    fieldErrors,
    name,
    setName,
    code,
    setCode,
    address,
    setAddress,
    deliveryAddress,
    setDeliveryAddress,
    areaNames,
    areaDraft,
    setAreaDraft,
    addArea,
    removeArea,
    headcount,
    mpsbPersonName,
    selectOfficer,
    mpsbEmail,
    setMpsbEmail,
    mpsbFrom,
    setMpsbFrom,
    mpsbTo,
    setMpsbTo,
    mpsbDocumentRef,
    setMpsbDocumentRef,
    mpsbPublishedAt,
    publishMpsb,
    setPublishMpsb,
    mpsbRequired,
    mpsbThreshold: MPSB_HEADCOUNT_THRESHOLD,
    openCreate,
    openEdit,
    close,
    submit,
  };
}
