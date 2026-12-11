import { describe, expect, it } from "vitest";
import {
  createAuthorityFindingSchema,
  remediateFindingSchema,
  setReadinessSchema,
  updateAuthorityInspectionSchema,
} from "@/schemas/k10";

describe("createAuthorityFindingSchema", () => {
  const base = { itemNo: "1", description: "Bestandsverzeichnis unvollständig", dueAt: "2027-01-31" };

  it("accepts number, deadline and wording", () => {
    expect(createAuthorityFindingSchema.parse(base)).toMatchObject(base);
  });

  it("requires the deadline from the protocol", () => {
    expect(createAuthorityFindingSchema.safeParse({ ...base, dueAt: undefined }).success).toBe(false);
  });

  it("requires the protocol number", () => {
    expect(createAuthorityFindingSchema.safeParse({ ...base, itemNo: " " }).success).toBe(false);
  });

  it("accepts an optional device code", () => {
    expect(createAuthorityFindingSchema.parse({ ...base, deviceCode: "INV-10001" }).deviceCode).toBe(
      "INV-10001",
    );
  });
});

describe("updateAuthorityInspectionSchema", () => {
  it("allows adding only the protocol later", () => {
    const parsed = updateAuthorityInspectionSchema.parse({
      protocolReceivedAt: "2026-12-20",
      protocolRef: "Az. 24-123",
    });
    expect(parsed).toEqual({ protocolReceivedAt: "2026-12-20", protocolRef: "Az. 24-123" });
  });

  it("rejects a negative fee", () => {
    expect(updateAuthorityInspectionSchema.safeParse({ feeEur: -5 }).success).toBe(false);
  });
});

describe("remediateFindingSchema", () => {
  it("carries the evidence file alongside the text", () => {
    const parsed = remediateFindingSchema.parse({
      remediationNote: "STK nachgeholt",
      remediatedAt: "2026-12-10",
      evidenceDataUrl: "data:application/pdf;base64,JVBERi0=",
      evidenceFileName: "stk-protokoll.pdf",
    });
    expect(parsed.evidenceFileName).toBe("stk-protokoll.pdf");
  });

  it("requires evidence text", () => {
    expect(
      remediateFindingSchema.safeParse({ remediationNote: "  ", remediatedAt: "2026-12-10" }).success,
    ).toBe(false);
  });
});

describe("setReadinessSchema", () => {
  it("accepts a document upload with file name", () => {
    const parsed = setReadinessSchema.parse({
      externalReady: false,
      documentDataUrl: "data:application/pdf;base64,JVBERi0=",
      documentFileName: "Hygieneplan.pdf",
    });
    expect(parsed.documentFileName).toBe("Hygieneplan.pdf");
  });

  it("keeps the filing location optional", () => {
    expect(setReadinessSchema.safeParse({ externalReady: true }).success).toBe(true);
    expect(setReadinessSchema.safeParse({ externalReady: "yes" }).success).toBe(false);
  });
});
