"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import type {
  CataloguePreviewDTO,
  InspectionResultCode,
  InspectionRunDTO,
  InspectionStepDraft,
  InspectionStepResultDTO,
} from "@/interfaces/pruefpartner";
import { api, ApiError } from "@/lib/http/apiClient";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { useActingTenantStore } from "@/store/actingTenantStore";
import { useInspectQueueStore } from "@/store/inspectQueueStore";
import { useOfflineQueueStore } from "@/store/offlineQueueStore";
import { toast } from "@/store/toastStore";
import {
  buildSealNote,
  failedStepsMissingEvidence,
  listSealBlockers,
  ratedStepCount,
  seedStepDraft,
  signatureKindsSatisfied,
  stepsPayloadFromDraft,
  type SealBlockerId,
} from "./inspectionProtocolHelpers";

const SEAL_BLOCKER_LABEL: Record<SealBlockerId, string> = {
  visit: "gateVisit",
  device: "gateDevice",
  steps: "gateSteps",
  evidence: "gateEvidence",
  inspector: "gateInspector",
  institution: "gateInstitution",
  label: "gateLabel",
};

type FieldErrors = {
  visitId?: string;
  signatures?: string;
  noPhotoReason?: string;
  labelNumber?: string;
  labelNextDue?: string;
  note?: string;
  general?: string;
};

function fieldFromApiError(e: unknown): FieldErrors {
  if (!(e instanceof ApiError)) return { general: String(e) };
  const details = e.details as { field?: string } | undefined;
  const field = details?.field;
  if (field === "visitId") return { visitId: e.message };
  if (field === "signatures") return { signatures: e.message };
  if (field === "noPhotoReason") return { noPhotoReason: e.message };
  if (field === "labelNumber") return { labelNumber: e.message };
  if (field === "labelNextDue") return { labelNextDue: e.message };
  if (field === "note") return { note: e.message };
  return { general: e.message };
}

const ROLE_KEYS = ["mfa", "verantwortlich", "technik", "leitung", "sonstige"] as const;

function institutionRoleLabel(
  role: string,
  t: ReturnType<typeof useTranslations<"pruefpartner">>,
): string | null {
  const code = role.trim();
  if (!code) return null;
  if ((ROLE_KEYS as readonly string[]).includes(code)) {
    return t(`signerRole_${code}` as "signerRole_mfa");
  }
  return code;
}

/** Orchestrates resolve → start → visit → scan → steps → signatures → complete. */
export function useInspectionProtocol(reference: string) {
  const t = useTranslations("pruefpartner");
  const router = useRouter();
  const online = useOnlineStatus();
  const tenantId = useInspectQueueStore((s) => s.tenantId);
  const tenantName = useInspectQueueStore((s) => s.tenantName);
  const markDone = useInspectQueueStore((s) => s.markDone);
  const setActingTenant = useActingTenantStore((s) => s.setActingTenant);
  const enqueueInspectionComplete = useOfflineQueueStore((s) => s.enqueueInspectionComplete);

  const [preview, setPreview] = useState<CataloguePreviewDTO | null>(null);
  const [run, setRun] = useState<InspectionRunDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [scanCode, setScanCode] = useState("");
  const [occasionCode, setOccasionCode] = useState("");
  const [testEquipmentId, setTestEquipmentId] = useState("");
  const [result, setResult] = useState<InspectionResultCode>("passed");
  const [defects, setDefects] = useState("");
  const [labelNumber, setLabelNumber] = useState("");
  const [labelNextDue, setLabelNextDue] = useState("");
  const [stepDraft, setStepDraft] = useState<InspectionStepDraft>({});
  const [attachmentHintAck, setAttachmentHintAck] = useState(false);

  const [inspectorAbsent, setInspectorAbsent] = useState(false);
  const [inspectorName, setInspectorName] = useState("");
  const [inspectorAbsentReason, setInspectorAbsentReason] = useState("");
  const [institutionAbsent, setInstitutionAbsent] = useState(false);
  const [institutionName, setInstitutionName] = useState("");
  const [institutionRole, setInstitutionRole] = useState("");
  const [institutionAbsentReason, setInstitutionAbsentReason] = useState("");

  const ensureTenant = useCallback(() => {
    if (tenantId) {
      setActingTenant({ tenantId, tenantName: tenantName ?? tenantId });
    }
  }, [tenantId, tenantName, setActingTenant]);

  const hydrateSignatures = useCallback((r: InspectionRunDTO) => {
    const insp = r.signatures?.find((s) => s.kind === "inspector");
    const inst = r.signatures?.find((s) => s.kind === "institution");
    if (insp) {
      setInspectorAbsent(insp.absent);
      setInspectorName(insp.signerName ?? "");
      setInspectorAbsentReason(insp.absentReason ?? "");
    }
    if (inst) {
      setInstitutionAbsent(inst.absent);
      setInstitutionName(inst.signerName ?? "");
      setInstitutionRole(inst.signerRole ?? "");
      setInstitutionAbsentReason(inst.absentReason ?? "");
    }
  }, []);

  const refresh = useCallback(async () => {
    ensureTenant();
    setLoading(true);
    setError(null);
    try {
      const p = await api<CataloguePreviewDTO>(
        `/api/partner/inspection-runs/resolve?reference=${encodeURIComponent(reference)}`,
      );
      setPreview(p);
      if (p.catalogue?.occasions.length === 1) {
        setOccasionCode(p.catalogue.occasions[0]!);
      }
      if (p.suggestedLabel) {
        setLabelNumber((prev) => prev.trim() || p.suggestedLabel!.number);
        setLabelNextDue((prev) => prev.trim() || p.suggestedLabel!.nextDue);
      }
      const runId = p.sealed ? p.sealedRunId : p.draftRunId;
      if (runId) {
        const res = await api<{ run: InspectionRunDTO }>(
          `/api/partner/inspection-runs/${encodeURIComponent(runId)}`,
        );
        setRun(res.run);
        setStepDraft(seedStepDraft(res.run.steps));
        hydrateSignatures(res.run);
        if (res.run.testEquipmentId) setTestEquipmentId(res.run.testEquipmentId);
        if (res.run.occasionCode) setOccasionCode(res.run.occasionCode);
        if (
          res.run.result === "passed" ||
          res.run.result === "passed_with_conditions" ||
          res.run.result === "failed"
        ) {
          setResult(res.run.result);
        }
        if (res.run.note) setDefects(res.run.note);
      } else {
        setRun(null);
      }
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t("loadFailed"));
    } finally {
      setLoading(false);
    }
  }, [reference, t, ensureTenant, hydrateSignatures]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const catalogue = preview?.catalogue ?? null;
  const catalogueSteps: InspectionStepResultDTO[] =
    run?.steps ?? catalogue?.steps.filter((s) => s.source === "catalogue") ?? [];
  const familySteps: InspectionStepResultDTO[] =
    catalogue?.steps.filter((s) => s.source === "family") ?? [];
  const displaySteps: InspectionStepResultDTO[] = [...catalogueSteps, ...familySteps];

  const eligibleEquipment = useMemo(() => {
    const list = preview?.eligibleEquipment ?? [];
    if (!catalogue?.traceabilityRequired) return list;
    return list.filter((e) => Boolean(e.traceabilityRef?.trim()));
  }, [preview, catalogue?.traceabilityRequired]);

  const visitStarted = Boolean(run?.visitStartedAt);
  const signaturesOk = signatureKindsSatisfied(run?.signatures);
  const missingEvidence = failedStepsMissingEvidence(catalogueSteps, stepDraft);

  const canStart = useMemo(() => {
    if (!catalogue) return false;
    if (preview?.sealed) return false;
    if (!preview?.qualificationGate.ok) return false;
    if (catalogue.missingBaseline) return false;
    if (catalogue.occasions.length > 0 && !occasionCode) return false;
    if (catalogue.testEquipmentClass && !testEquipmentId && !catalogue.noCatalogue) return false;
    if (catalogue.traceabilityRequired && testEquipmentId) {
      const eq = preview?.eligibleEquipment.find((e) => e.id === testEquipmentId);
      if (eq && !eq.traceabilityRef?.trim()) return false;
    }
    return true;
  }, [catalogue, preview, occasionCode, testEquipmentId]);

  const ratedCount = ratedStepCount(stepDraft, displaySteps);
  const catalogueRatedCount = ratedStepCount(stepDraft, catalogueSteps);
  const stepsComplete =
    Boolean(catalogue?.noCatalogue) ||
    catalogueSteps.length === 0 ||
    catalogueRatedCount >= catalogueSteps.length;

  // Server auto-fills missing label/next-due on seal; suggestedLabel covers the empty prefill race.
  const labelOk =
    !catalogue?.requiresLabel ||
    result === "failed" ||
    Boolean(preview?.suggestedLabel) ||
    (/^[A-Z]{2}-\d{4}-\d{4}$/.test(labelNumber.trim()) && Boolean(labelNextDue.trim()));

  const canComplete =
    stepsComplete &&
    visitStarted &&
    signaturesOk &&
    missingEvidence.length === 0 &&
    labelOk &&
    Boolean(run?.deviceConfirmed || run?.deviceConfirmSkipped);

  const startRun = useCallback(async () => {
    if (preview?.sealed) {
      toast.error(t("sealedTitle"));
      return;
    }
    setBusy(true);
    setFieldErrors({});
    try {
      const res = await api<{ run: InspectionRunDTO }>("/api/partner/inspection-runs", {
        method: "POST",
        body: JSON.stringify({
          reference,
          occasionCode: occasionCode || null,
          testEquipmentId: testEquipmentId || null,
        }),
      });
      setRun(res.run);
      setStepDraft(seedStepDraft(res.run.steps));
      hydrateSignatures(res.run);
      toast.success(t("startRun"));
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : t("loadFailed"));
    } finally {
      setBusy(false);
    }
  }, [preview?.sealed, reference, occasionCode, testEquipmentId, t, hydrateSignatures]);

  const discardDraft = useCallback(async () => {
    const runId = run?.id ?? preview?.draftRunId;
    if (!runId || preview?.sealed || run?.sealed) {
      toast.error(t("sealedTitle"));
      return;
    }
    if (typeof window !== "undefined" && !window.confirm(t("startOverConfirm"))) {
      return;
    }
    setBusy(true);
    setFieldErrors({});
    try {
      await api(`/api/partner/inspection-runs/${encodeURIComponent(runId)}`, {
        method: "DELETE",
      });
      setRun(null);
      setStepDraft({});
      setResult("passed");
      setDefects("");
      setScanCode("");
      setOccasionCode("");
      setTestEquipmentId("");
      toast.success(t("startOverDone"));
      await refresh();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : t("startOverFailed"));
    } finally {
      setBusy(false);
    }
  }, [run, preview?.draftRunId, preview?.sealed, t, refresh]);

  const startVisit = useCallback(async () => {
    if (!run) return;
    setBusy(true);
    setFieldErrors({});
    try {
      const res = await api<{ visit: { visitId: string; startedAt: string } }>(
        `/api/partner/inspection-runs/${run.id}/visit/start`,
        { method: "POST", body: "{}" },
      );
      setRun({
        ...run,
        visitId: res.visit.visitId,
        visitStartedAt: res.visit.startedAt,
      });
      toast.success(t("visitStarted"));
    } catch (e) {
      setFieldErrors(fieldFromApiError(e));
      toast.error(e instanceof ApiError ? e.message : t("visitStartFailed"));
    } finally {
      setBusy(false);
    }
  }, [run, t]);

  /** Resume an ended site visit (if needed), then attach it to this run. */
  const resumeVisit = useCallback(async () => {
    if (!run) return;
    const siteVisitId = run.visitId ?? preview?.visitId ?? null;
    setBusy(true);
    setFieldErrors({});
    try {
      if (siteVisitId && preview?.visitCompletedAt) {
        await api(`/api/partner/inspect/visits/${encodeURIComponent(siteVisitId)}/resume`, {
          method: "POST",
          body: "{}",
        });
      }
      const res = await api<{ visit: { visitId: string; startedAt: string } }>(
        `/api/partner/inspection-runs/${run.id}/visit/start`,
        { method: "POST", body: "{}" },
      );
      setRun({
        ...run,
        visitId: res.visit.visitId,
        visitStartedAt: res.visit.startedAt,
      });
      toast.success(t("visitStarted"));
      await refresh();
    } catch (e) {
      setFieldErrors(fieldFromApiError(e));
      toast.error(e instanceof ApiError ? e.message : t("visitStartFailed"));
    } finally {
      setBusy(false);
    }
  }, [run, preview?.visitId, preview?.visitCompletedAt, t, refresh]);

  const saveSignature = useCallback(
    async (kind: "inspector" | "institution", imageDataUrl?: string | null) => {
      if (!run) return;
      setBusy(true);
      setFieldErrors({});
      try {
        const absent = kind === "inspector" ? inspectorAbsent : institutionAbsent;
        const absentReason =
          kind === "inspector" ? inspectorAbsentReason : institutionAbsentReason;
        if (absent && !absentReason.trim()) {
          setFieldErrors({ signatures: t("absentReasonRequired") });
          toast.error(t("absentReasonRequired"));
          return;
        }
        await api(`/api/partner/inspection-runs/${run.id}/signatures`, {
          method: "PUT",
          body: JSON.stringify({
            kind,
            absent,
            absentReason: absent ? absentReason.trim() : null,
            signerName: absent
              ? null
              : kind === "inspector"
                ? inspectorName.trim() || null
                : institutionName.trim() || null,
            signerRole:
              kind === "institution" && !absent
                ? institutionRoleLabel(institutionRole, t)
                : null,
            signedAt: absent ? null : new Date().toISOString(),
            imageDataUrl: absent ? null : imageDataUrl ?? null,
          }),
        });
        const res = await api<{ run: InspectionRunDTO }>(`/api/partner/inspection-runs/${run.id}`);
        setRun(res.run);
        hydrateSignatures(res.run);
        toast.success(t("signatureSaved"));
      } catch (e) {
        setFieldErrors(fieldFromApiError(e));
        toast.error(e instanceof ApiError ? e.message : t("signatureSaveFailed"));
      } finally {
        setBusy(false);
      }
    },
    [
      run,
      inspectorAbsent,
      inspectorAbsentReason,
      inspectorName,
      institutionAbsent,
      institutionAbsentReason,
      institutionName,
      institutionRole,
      t,
      hydrateSignatures,
    ],
  );

  const submitPartnerHints = useCallback(async () => {
    if (!run) return;
    const steps = run.steps;
    for (const s of steps) {
      const d = stepDraft[s.stepId];
      if (!d?.mpsbHint) continue;
      const text = d.mpsbText?.trim();
      if (!text) continue;
      await api(`/api/partner/inspection-runs/${run.id}/partner-hint`, {
        method: "POST",
        body: JSON.stringify({ text, stepLabel: s.label }),
      });
    }
  }, [run, stepDraft]);

  const confirmScan = useCallback(
    async (skip = false, codeOverride?: string) => {
      if (!run) return;
      const code = (codeOverride ?? scanCode).trim();
      if (!skip && !code) return;
      setBusy(true);
      try {
        await api(`/api/partner/inspection-runs/${run.id}/confirm-device`, {
          method: "POST",
          body: JSON.stringify(skip ? { skip: true } : { code }),
        });
        setRun({ ...run, deviceConfirmed: true, deviceConfirmSkipped: skip });
        setScanCode("");
        toast.success(skip ? t("scanSkippedNote") : t("scanConfirmed"));
      } catch (e) {
        toast.error(e instanceof ApiError ? e.message : t("scanMismatch"));
      } finally {
        setBusy(false);
      }
    },
    [run, scanCode, t],
  );

  const saveSteps = useCallback(async () => {
    if (!run) return;
    await api(`/api/partner/inspection-runs/${run.id}/steps`, {
      method: "PATCH",
      body: JSON.stringify({ steps: stepsPayloadFromDraft(stepDraft) }),
    });
    const res = await api<{ run: InspectionRunDTO }>(`/api/partner/inspection-runs/${run.id}`);
    setRun(res.run);
    setStepDraft(seedStepDraft(res.run.steps));
  }, [run, stepDraft]);

  const saveStepsWithToast = useCallback(async () => {
    if (!visitStarted) {
      setFieldErrors({ visitId: t("visitRequiredBeforeSteps") });
      toast.error(t("visitRequiredBeforeSteps"));
      return;
    }
    try {
      await saveSteps();
      toast.success(t("saveSteps"));
    } catch (e) {
      setFieldErrors(fieldFromApiError(e));
      toast.error(e instanceof ApiError ? e.message : t("saveFailed"));
    }
  }, [saveSteps, t, visitStarted]);

  const updateStepDraft = useCallback((stepId: string, next: InspectionStepDraft[string]) => {
    setStepDraft((prev) => ({
      ...prev,
      [stepId]: { ...prev[stepId], ...next },
    }));
  }, []);

  const uploadStepPhoto = useCallback(
    async (stepId: string, file: File) => {
      if (!run) return;
      setBusy(true);
      setFieldErrors({});
      try {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(new Error("read failed"));
          reader.readAsDataURL(file);
        });
        await api(`/api/partner/inspection-runs/${run.id}/steps/${encodeURIComponent(stepId)}/photo`, {
          method: "POST",
          body: JSON.stringify({ dataUrl }),
        });
        const res = await api<{ run: InspectionRunDTO }>(`/api/partner/inspection-runs/${run.id}`);
        setRun(res.run);
        setStepDraft(seedStepDraft(res.run.steps));
        toast.success(t("photoUploaded"));
      } catch (e) {
        setFieldErrors(fieldFromApiError(e));
        toast.error(e instanceof ApiError ? e.message : t("photoUploadFailed"));
      } finally {
        setBusy(false);
      }
    },
    [run, t],
  );

  const completeRun = useCallback(async () => {
    if (!run) return;
    const deviceOk = Boolean(run.deviceConfirmed || run.deviceConfirmSkipped);
    const blockers = listSealBlockers({
      visitStarted,
      deviceOk,
      stepsComplete,
      missingEvidence: missingEvidence.length,
      signatures: run.signatures,
      labelOk,
    });
    if (blockers.length > 0) {
      const items = blockers.map((id) => t(SEAL_BLOCKER_LABEL[id])).join(", ");
      const first = blockers[0]!;
      if (first === "visit") setFieldErrors({ visitId: t("visitRequiredBeforeSeal") });
      else if (first === "inspector" || first === "institution") {
        setFieldErrors({ signatures: t("signaturesRequired") });
      } else if (first === "evidence") {
        setFieldErrors({ noPhotoReason: t("failedStepEvidenceRequired") });
      } else if (first === "label") {
        setFieldErrors({ labelNumber: t("gateLabel") });
      }
      toast.error(t("sealBlocked", { items }));
      return;
    }
    if (catalogue?.traceabilityRequired && testEquipmentId) {
      const eq = preview?.eligibleEquipment.find((e) => e.id === testEquipmentId);
      if (eq && !eq.traceabilityRef?.trim()) {
        toast.error(t("traceabilityHint"));
        return;
      }
    }
    const noteRequired =
      result === "passed_with_conditions" || result === "failed";
    if (noteRequired && !defects.trim()) {
      setFieldErrors({ note: t("conditionsNoteRequired") });
      toast.error(t("conditionsNoteRequired"));
      return;
    }
    setBusy(true);
    setFieldErrors({});
    const idempotencyKey = `pp-${run.id}-${Date.now()}`;
    const note = buildSealNote({ defects, familySteps, stepDraft });
    const visitIdToEnd = run.visitId ?? preview?.visitId ?? null;
    try {
      if (!online) {
        await enqueueInspectionComplete({
          runId: run.id,
          reference,
          idempotencyKey,
          result,
          note,
          stepDraft: Object.fromEntries(
            Object.entries(stepDraft)
              .filter(([k]) => !k.startsWith("family-"))
              .map(([k, v]) => [
                k,
                {
                  confirmed: v.rating === "ok" ? true : v.rating === "defect" ? false : v.confirmed,
                  measuredValue: v.measuredValue,
                },
              ]),
          ),
        });
        toast.info(t("offlineQueued"));
        markDone(reference);
        router.push("/inspect/heute");
        return;
      }
      await saveSteps();
      try {
        await submitPartnerHints();
      } catch {
        /* hint is advisory — do not block seal if clarification write fails */
      }
      const needsLabel = Boolean(catalogue?.requiresLabel) && result !== "failed";
      const res = await api<{ run: InspectionRunDTO }>(
        `/api/partner/inspection-runs/${run.id}/complete`,
        {
          method: "POST",
          headers: { "Idempotency-Key": idempotencyKey },
          body: JSON.stringify({
            result,
            note,
            ...(needsLabel
              ? {
                  // Empty → server allocates number + computes next due from duty interval.
                  labelNumber: labelNumber.trim() || null,
                  labelNextDue: labelNextDue.trim() || null,
                }
              : {}),
          }),
        },
      );
      setRun(res.run);
      markDone(reference);
      toast.success(t("sealedTitle"));
      if (visitIdToEnd) {
        try {
          await api(`/api/partner/inspect/visits/${encodeURIComponent(visitIdToEnd)}/end`, {
            method: "POST",
            body: "{}",
          });
          toast.info(t("visitEndedAfterSeal"));
        } catch {
          /* seal already succeeded — ending visit is best-effort */
        }
      }
      router.push("/inspect/heute");
    } catch (e) {
      setFieldErrors(fieldFromApiError(e));
      toast.error(e instanceof ApiError ? e.message : t("completeFailed"));
    } finally {
      setBusy(false);
    }
  }, [
    run,
    visitStarted,
    stepsComplete,
    missingEvidence,
    labelOk,
    catalogue,
    testEquipmentId,
    preview,
    t,
    online,
    enqueueInspectionComplete,
    reference,
    result,
    defects,
    familySteps,
    stepDraft,
    labelNumber,
    labelNextDue,
    markDone,
    saveSteps,
    submitPartnerHints,
    router,
  ]);

  return {
    tenantId,
    tenantName,
    preview,
    run,
    catalogue,
    catalogueSteps,
    familySteps,
    displaySteps,
    eligibleEquipment,
    loading,
    busy,
    error,
    fieldErrors,
    scanCode,
    setScanCode,
    occasionCode,
    setOccasionCode,
    testEquipmentId,
    setTestEquipmentId,
    result,
    setResult,
    defects,
    setDefects,
    labelNumber,
    setLabelNumber,
    labelNextDue,
    setLabelNextDue,
    stepDraft,
    updateStepDraft,
    attachmentHintAck,
    setAttachmentHintAck,
    canStart,
    canComplete,
    stepsComplete,
    ratedCount,
    visitStarted,
    signaturesOk,
    missingEvidence,
    labelOk,
    siteVisitEnded: Boolean(preview?.visitCompletedAt),
    siteVisitAlready: Boolean(preview?.visitStartedAt && !preview?.visitCompletedAt),
    inspectorAbsent,
    setInspectorAbsent,
    inspectorName,
    setInspectorName,
    inspectorAbsentReason,
    setInspectorAbsentReason,
    institutionAbsent,
    setInstitutionAbsent,
    institutionName,
    setInstitutionName,
    institutionRole,
    setInstitutionRole,
    institutionAbsentReason,
    setInstitutionAbsentReason,
    sealed: Boolean(preview?.sealed || run?.sealed),
    deviceOk: Boolean(run?.deviceConfirmed || run?.deviceConfirmSkipped),
    needsOccasion: Boolean(catalogue?.occasions.length && !occasionCode && !run && !preview?.sealed),
    blockedQual: Boolean(preview && !preview.qualificationGate.ok),
    blockedBaseline: Boolean(catalogue?.missingBaseline),
    noMatch: !catalogue,
    certificateOnly: Boolean(catalogue?.noCatalogue),
    canDiscardDraft: Boolean((run || preview?.draftRunId) && !preview?.sealed && !run?.sealed),
    startRun,
    discardDraft,
    startVisit,
    resumeVisit,
    saveSignature,
    uploadStepPhoto,
    confirmScan,
    saveStepsWithToast,
    completeRun,
    refresh,
  };
}
