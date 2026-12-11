"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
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
import { Textarea } from "@/components/ui/textarea";
import type { AuthorityFindingDTO, AuthorityInspectionDTO } from "@/interfaces";

export const MAX_EVIDENCE_BYTES = 5 * 1024 * 1024;

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error("read failed"));
    reader.readAsDataURL(file);
  });
}

export type RemediateSubmit = {
  remediationNote: string;
  remediatedAt: string;
  evidenceDataUrl: string | null;
  evidenceFileName: string | null;
  notifyRecipient: string | null;
};

/** Step 11 — what was done, when, proven by what. */
export function RemediateFindingDialog({
  finding,
  busy,
  onOpenChange,
  onSubmit,
}: {
  finding: AuthorityFindingDTO | null;
  busy: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (input: RemediateSubmit) => Promise<void>;
}) {
  return (
    <Dialog open={Boolean(finding)} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        {finding ? (
          <RemediateForm
            key={finding.id}
            finding={finding}
            busy={busy}
            onCancel={() => onOpenChange(false)}
            onSubmit={onSubmit}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function RemediateForm({
  finding,
  busy,
  onCancel,
  onSubmit,
}: {
  finding: AuthorityFindingDTO;
  busy: boolean;
  onCancel: () => void;
  onSubmit: (input: RemediateSubmit) => Promise<void>;
}) {
  const t = useTranslations("pages.authority.dialog");
  const [remediatedAt, setRemediatedAt] = useState(todayIso);
  const [note, setNote] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [notifyRecipient, setNotifyRecipient] = useState("");

  const submit = async () => {
    if (!note.trim() || !remediatedAt) return;
    const evidenceDataUrl = file ? await readAsDataUrl(file) : null;
    await onSubmit({
      remediationNote: note.trim(),
      remediatedAt,
      evidenceDataUrl,
      evidenceFileName: file?.name ?? null,
      notifyRecipient: notifyRecipient.trim() || null,
    });
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t("remediateTitleNo", { no: finding.itemNo ?? "–" })}</DialogTitle>
        <DialogDescription>{t("remediateHintFull")}</DialogDescription>
      </DialogHeader>
      <p className="rounded-md bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
        {finding.description}
      </p>
      <div className="space-y-3">
        <div className="space-y-1.5">
          <Label className="text-xs">{t("remediatedOn")}</Label>
          <Input
            type="date"
            value={remediatedAt}
            max={todayIso()}
            onChange={(e) => setRemediatedAt(e.target.value)}
            data-testid="remediate-date"
          />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs">{t("evidenceText")}</Label>
          <Textarea
            className="min-h-[88px]"
            value={note}
            placeholder={t("evidencePlaceholder")}
            onChange={(e) => setNote(e.target.value)}
            data-testid="remediate-note"
          />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs">{t("attachment")}</Label>
          <Input
            type="file"
            accept="application/pdf,image/*"
            onChange={(e) => {
              const next = e.target.files?.[0] ?? null;
              if (next && next.size > MAX_EVIDENCE_BYTES) {
                setFile(null);
                setFileError(t("attachmentTooLarge"));
                return;
              }
              setFileError(null);
              setFile(next);
            }}
          />
          {fileError ? <p className="text-xs text-destructive">{fileError}</p> : null}
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs">{t("notifyRecipient")}</Label>
          <Input value={notifyRecipient} onChange={(e) => setNotifyRecipient(e.target.value)} />
        </div>
      </div>
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onCancel}>
          {t("cancel")}
        </Button>
        <Button
          type="button"
          disabled={busy || !note.trim() || !remediatedAt}
          onClick={() => void submit()}
          data-testid="remediate-save"
        >
          {t("save")}
        </Button>
      </DialogFooter>
    </>
  );
}

/** Step 12 — the authority's confirmation closes the finding. */
export function ConfirmFindingDialog({
  finding,
  busy,
  onOpenChange,
  onSubmit,
}: {
  finding: AuthorityFindingDTO | null;
  busy: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (provenAt: string) => Promise<void>;
}) {
  return (
    <Dialog open={Boolean(finding)} onOpenChange={onOpenChange}>
      <DialogContent>
        {finding ? (
          <ConfirmForm
            key={finding.id}
            finding={finding}
            busy={busy}
            onCancel={() => onOpenChange(false)}
            onSubmit={onSubmit}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function ConfirmForm({
  finding,
  busy,
  onCancel,
  onSubmit,
}: {
  finding: AuthorityFindingDTO;
  busy: boolean;
  onCancel: () => void;
  onSubmit: (provenAt: string) => Promise<void>;
}) {
  const t = useTranslations("pages.authority.dialog");
  const [provenAt, setProvenAt] = useState(todayIso);
  const min = finding.remediatedAt ?? undefined;
  const tooEarly = Boolean(min && provenAt < min);

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t("confirmTitle", { no: finding.itemNo ?? "–" })}</DialogTitle>
        <DialogDescription>{t("confirmHint")}</DialogDescription>
      </DialogHeader>
      <div className="space-y-1.5">
        <Label className="text-xs">{t("confirmedOn")}</Label>
        <Input
          type="date"
          value={provenAt}
          min={min}
          max={todayIso()}
          onChange={(e) => setProvenAt(e.target.value)}
          data-testid="confirm-date"
        />
        {tooEarly ? (
          <p className="text-xs text-destructive">{t("confirmBeforeRemediation")}</p>
        ) : null}
      </div>
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onCancel}>
          {t("cancel")}
        </Button>
        <Button
          type="button"
          disabled={busy || !provenAt || tooEarly}
          onClick={() => void onSubmit(provenAt)}
          data-testid="confirm-save"
        >
          {t("save")}
        </Button>
      </DialogFooter>
    </>
  );
}

export type ProtocolSubmit = {
  protocolReceivedAt: string | null;
  protocolRef: string | null;
  feeEur: number | null;
  legalBasis: string | null;
};

/** Step 9, second half — the official protocol arrives after the visit. */
export function InspectionProtocolDialog({
  inspection,
  busy,
  onOpenChange,
  onSubmit,
}: {
  inspection: AuthorityInspectionDTO | null;
  busy: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (input: ProtocolSubmit) => Promise<void>;
}) {
  return (
    <Dialog open={Boolean(inspection)} onOpenChange={onOpenChange}>
      <DialogContent>
        {inspection ? (
          <ProtocolForm
            key={inspection.id}
            inspection={inspection}
            busy={busy}
            onCancel={() => onOpenChange(false)}
            onSubmit={onSubmit}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function ProtocolForm({
  inspection,
  busy,
  onCancel,
  onSubmit,
}: {
  inspection: AuthorityInspectionDTO;
  busy: boolean;
  onCancel: () => void;
  onSubmit: (input: ProtocolSubmit) => Promise<void>;
}) {
  const t = useTranslations("pages.authority");
  const [receivedAt, setReceivedAt] = useState(inspection.protocolReceivedAt ?? todayIso());
  const [ref, setRef] = useState(inspection.protocolRef ?? "");
  const [fee, setFee] = useState(inspection.feeEur != null ? String(inspection.feeEur) : "");
  const [legal, setLegal] = useState(inspection.legalBasis ?? "");

  const feeValue = fee.trim() ? Number(fee.replace(",", ".")) : null;
  const feeInvalid = feeValue != null && (Number.isNaN(feeValue) || feeValue < 0);
  const tooEarly = Boolean(receivedAt && receivedAt < inspection.visitedAt);

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t("protocol.title", { name: inspection.authorityName })}</DialogTitle>
        <DialogDescription>{t("protocol.hint")}</DialogDescription>
      </DialogHeader>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label className="text-xs">{t("inspections.protocolReceived")}</Label>
          <Input
            type="date"
            value={receivedAt}
            min={inspection.visitedAt}
            onChange={(e) => setReceivedAt(e.target.value)}
            data-testid="protocol-received"
          />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs">{t("inspections.protocolRef")}</Label>
          <Input value={ref} onChange={(e) => setRef(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs">{t("inspections.fee")}</Label>
          <Input value={fee} inputMode="decimal" onChange={(e) => setFee(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs">{t("inspections.legalBasis")}</Label>
          <Input value={legal} onChange={(e) => setLegal(e.target.value)} />
        </div>
      </div>
      {tooEarly ? <p className="text-xs text-destructive">{t("protocol.beforeVisit")}</p> : null}
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onCancel}>
          {t("cancel")}
        </Button>
        <Button
          type="button"
          disabled={busy || feeInvalid || tooEarly}
          onClick={() =>
            void onSubmit({
              protocolReceivedAt: receivedAt || null,
              protocolRef: ref.trim() || null,
              feeEur: feeValue,
              legalBasis: legal.trim() || null,
            })
          }
          data-testid="protocol-save"
        >
          {t("save")}
        </Button>
      </DialogFooter>
    </>
  );
}
