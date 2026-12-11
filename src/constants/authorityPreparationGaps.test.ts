import { describe, expect, it } from "vitest";
import {
  ALL_PREPARATION_GAPS,
  PREPARATION_GAPS,
  assignGapsToItems,
} from "@/constants/authorityPreparationGaps";

describe("assignGapsToItems", () => {
  const mpItems = [
    { id: "draft", position: 1, mapsToSection: "bestandsverzeichnis", covered: true },
    { id: "risk", position: 12, mapsToSection: "aufbereitung", covered: true },
    { id: "routine", position: 16, mapsToSection: "aufbereitung", covered: true },
    { id: "water", position: 17, mapsToSection: "aufbereitung", covered: true },
    { id: "sterile", position: 18, mapsToSection: "aufbereitung", covered: true },
    { id: "batch", position: 19, mapsToSection: "aufbereitung", covered: true },
    { id: "external", position: 20, mapsToSection: "aufbereitung", covered: true },
    { id: "report", position: 22, mapsToSection: "meldewesen", covered: true },
  ];

  it("pins each aufbereitung gap to its checklist position on CL-MP-DE", () => {
    const byItem = assignGapsToItems("CL-MP-DE", mpItems);
    expect(byItem.get("risk")).toBeUndefined();
    expect(byItem.get("external")).toBeUndefined();
    expect(byItem.get("routine")?.map((g) => g.code)).toEqual(["open_daily_equipment"]);
    expect(byItem.get("water")?.map((g) => g.code)).toEqual(["open_daily_water"]);
    expect(byItem.get("sterile")?.map((g) => g.code)).toEqual(["open_daily_sterile"]);
    expect(byItem.get("batch")?.map((g) => g.code)).toEqual(["unreleased_batches"]);
    expect(byItem.get("report")?.map((g) => g.code)).toEqual([
      "unassessed_incidents",
      "unreported_incidents",
    ]);
  });

  it("falls back to the only covered aufbereitung item on CL-HYG-DE", () => {
    const byItem = assignGapsToItems("CL-HYG-DE", [
      { id: "auf", position: 5, mapsToSection: "aufbereitung", covered: true },
    ]);
    expect(byItem.get("auf")?.map((g) => g.code)).toEqual([
      "open_daily_equipment",
      "open_daily_water",
      "open_daily_sterile",
      "unreleased_batches",
    ]);
  });
});

describe("PREPARATION_GAPS targets", () => {
  it("keeps unique targets so gapCounts can key by href", () => {
    const targets = ALL_PREPARATION_GAPS.map((g) => g.target);
    expect(new Set(targets).size).toBe(targets.length);
  });

  it("maps aufbereitung gaps to reprocessing deep links", () => {
    expect(PREPARATION_GAPS.aufbereitung?.map((g) => g.target)).toEqual([
      "/reprocessing?section=checks&scope=equipment&openToday=1",
      "/reprocessing?section=checks&scope=water,chemistry&openToday=1",
      "/reprocessing?section=checks&scope=sterile_storage&openToday=1",
      "/reprocessing?section=batches&open=1",
    ]);
  });
});
