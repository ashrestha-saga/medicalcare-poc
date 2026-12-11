import { describe, expect, it } from "vitest";
import {
  draftFromMeasuredValue,
  failedStepsMissingEvidence,
  listSealBlockers,
  liveStepLimitStatus,
  protocolChecklist,
  signatureKindsSatisfied,
  stepsPayloadFromDraft,
} from "./inspectionProtocolHelpers";
import type { InspectionStepResultDTO } from "@/interfaces/pruefpartner";

const baseStep = (id: string, over: Partial<InspectionStepResultDTO> = {}): InspectionStepResultDTO => ({
  stepId: id,
  position: 1,
  label: id,
  isMeasurement: false,
  unit: null,
  limitText: null,
  limitSource: null,
  comparedToBaseline: false,
  baselineValue: null,
  triggerNote: null,
  confirmed: null,
  measuredValue: null,
  withinLimit: null,
  baselineFlag: false,
  note: null,
  source: "catalogue",
  ...over,
});

describe("live measurement limit → pass/fail", () => {
  const measureStep = baseStep("pe", {
    isMeasurement: true,
    limitText: "≤ 0,30",
    unit: "Ω",
    withinLimit: false,
    confirmed: false,
    measuredValue: "0.5",
  });

  it("re-evaluates draft value so correcting an exceedance unlocks within-limit", () => {
    expect(liveStepLimitStatus(measureStep).outsideLimit).toBe(true);
    expect(
      liveStepLimitStatus(measureStep, { measuredValue: "0.2" }).outsideLimit,
    ).toBe(false);
    expect(
      liveStepLimitStatus(measureStep, { measuredValue: "0.2" }).withinLimit,
    ).toBe(true);
  });

  it("auto-rates pass when value is within limit", () => {
    expect(draftFromMeasuredValue(measureStep, "0.2")).toMatchObject({
      measuredValue: "0.2",
      rating: "ok",
      confirmed: true,
    });
  });

  it("auto-rates defect when value exceeds limit", () => {
    expect(draftFromMeasuredValue(measureStep, "0.4")).toMatchObject({
      measuredValue: "0.4",
      rating: "defect",
      confirmed: false,
    });
  });

  it("clears rating when measurement is emptied", () => {
    expect(draftFromMeasuredValue(measureStep, "")).toMatchObject({
      rating: null,
      confirmed: null,
    });
  });

  it("does not require evidence after correcting to within limit with pass rating", () => {
    expect(
      failedStepsMissingEvidence([measureStep], {
        pe: { measuredValue: "0.2", rating: "ok", confirmed: true },
      }),
    ).toEqual([]);
  });
});

describe("protocolChecklist", () => {
  it("follows the same flags the seal uses and names the first gap", () => {
    const gates = protocolChecklist({
      visitStarted: true,
      deviceOk: false,
      stepsComplete: false,
      missingEvidence: 1,
      signatures: [],
    });
    expect(gates.find((g) => !g.done)?.id).toBe("device");
    expect(gates.find((g) => g.id === "evidence")?.done).toBe(false);
    expect(gates.find((g) => g.id === "visit")?.done).toBe(true);
  });
});

describe("listSealBlockers", () => {
  it("includes label when labelOk is false", () => {
    expect(
      listSealBlockers({
        visitStarted: true,
        deviceOk: true,
        stepsComplete: true,
        missingEvidence: 0,
        signatures: [
          { kind: "inspector", signedAt: "x", absent: false },
          { kind: "institution", signedAt: null, absent: true },
        ],
        labelOk: false,
      }),
    ).toEqual(["label"]);
  });
});

describe("inspectionProtocolHelpers Phase 1 gates", () => {
  it("requires both signature kinds", () => {
    expect(signatureKindsSatisfied([])).toBe(false);
    expect(
      signatureKindsSatisfied([{ kind: "inspector", signedAt: "x", absent: false }]),
    ).toBe(false);
    expect(
      signatureKindsSatisfied([
        { kind: "inspector", signedAt: "x", absent: false },
        { kind: "institution", signedAt: null, absent: true },
      ]),
    ).toBe(true);
  });

  it("flags failed steps missing photo/reason", () => {
    const steps = [baseStep("a", { photoCount: 0 }), baseStep("b", { photoCount: 1 })];
    expect(
      failedStepsMissingEvidence(steps, {
        a: { rating: "defect" },
        b: { rating: "defect" },
      }),
    ).toEqual(["a"]);
    expect(
      failedStepsMissingEvidence(steps, {
        a: { rating: "defect", noPhotoReason: "covered" },
      }),
    ).toEqual([]);
  });

  it("sends noPhotoReason for defect ratings", () => {
    const payload = stepsPayloadFromDraft({
      s1: { rating: "defect", noPhotoReason: "no access" },
      s2: { rating: "ok" },
    });
    expect(payload.find((p) => p.stepId === "s1")?.noPhotoReason).toBe("no access");
    expect(payload.find((p) => p.stepId === "s2")?.noPhotoReason).toBeNull();
  });
});
