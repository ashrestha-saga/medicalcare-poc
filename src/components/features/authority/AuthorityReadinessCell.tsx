"use client";

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import {
  MAX_EVIDENCE_BYTES,
  readAsDataUrl,
} from "@/components/features/authority/AuthorityFindingDialogs";
import type { ReadinessSubmit } from "@/components/hooks/authority/useAuthorityList";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { PreparationItemDTO } from "@/interfaces";
import { toast } from "@/store/toastStore";

/** Outside-the-app checklist item: upload the proof, then tick "laid out". */
export function ReadinessCell({
  itemId,
  readiness,
  canManage,
  locked,
  onSave,
}: {
  itemId: string;
  readiness: PreparationItemDTO["readiness"];
  canManage: boolean;
  locked: boolean;
  onSave: (itemId: string, input: ReadinessSubmit) => Promise<boolean>;
}) {
  const t = useTranslations("pages.authority");
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [docRef, setDocRef] = useState<string | null>(null);

  const hasDocument = Boolean(readiness?.documentBlobId);
  const ready = Boolean(readiness?.externalReady && hasDocument);
  const editable = canManage && !locked && !busy;
  const savedRef = readiness?.documentRef ?? "";

  const save = async (input: ReadinessSubmit) => {
    setBusy(true);
    try {
      await onSave(itemId, input);
    } finally {
      setBusy(false);
    }
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_EVIDENCE_BYTES) {
      toast.error(t("dialog.attachmentTooLarge"));
      return;
    }
    const dataUrl = await readAsDataUrl(file);
    await save({
      externalReady: ready,
      documentDataUrl: dataUrl,
      documentFileName: file.name,
    });
  };

  return (
    <div className="flex max-w-[14rem] flex-col gap-1.5">
      {hasDocument ? (
        <div className="flex items-center gap-2 text-xs">
          <a
            href={`/api/attachments/${readiness!.documentBlobId}`}
            target="_blank"
            rel="noreferrer"
            className="truncate underline underline-offset-2"
            title={readiness?.documentFileName ?? undefined}
          >
            {readiness?.documentFileName || t("prep.viewDocument")}
          </a>
          {editable ? (
            <button
              type="button"
              className="shrink-0 text-muted-foreground underline underline-offset-2"
              onClick={() => fileRef.current?.click()}
            >
              {t("prep.replaceDocument")}
            </button>
          ) : null}
        </div>
      ) : (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-8 text-xs"
          disabled={!editable}
          onClick={() => fileRef.current?.click()}
        >
          {busy ? t("prep.uploading") : t("prep.uploadDocument")}
        </Button>
      )}
      <input
        ref={fileRef}
        type="file"
        className="hidden"
        accept=".pdf,image/*,.doc,.docx,.xls,.xlsx"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          void onFile(file);
        }}
      />

      <label
        className="flex items-center gap-2 text-xs text-muted-foreground"
        title={hasDocument ? undefined : t("prep.documentRequired")}
      >
        <input
          type="checkbox"
          checked={ready}
          disabled={!editable || !hasDocument}
          onChange={(e) => void save({ externalReady: e.target.checked })}
        />
        {t("prep.laidOut")}
      </label>
      {!hasDocument && readiness?.externalReady ? (
        <p className="text-[11px] text-amber-700 dark:text-amber-300">
          {t("prep.legacyTickNeedsDocument")}
        </p>
      ) : null}

      <Input
        className="h-8 text-xs"
        placeholder={t("prep.documentRef")}
        value={docRef ?? savedRef}
        disabled={!canManage || locked}
        onChange={(e) => setDocRef(e.target.value)}
        onBlur={() => {
          if (docRef == null || docRef === savedRef) return;
          void save({ externalReady: ready, documentRef: docRef }).then(() => setDocRef(null));
        }}
      />
      {locked ? (
        <p className="text-[11px] text-muted-foreground">{t("prep.lockedDuringSession")}</p>
      ) : null}
    </div>
  );
}
