import { describe, expect, it } from "vitest";
import {
  autoAssignHorizonDays,
  isAutoAssignDutiesEnabled,
  parseAutoAssignDutiesFlags,
} from "./autoAssignDuties";

describe("autoAssignDuties feature flag", () => {
  it("defaults off", () => {
    expect(isAutoAssignDutiesEnabled(null)).toBe(false);
    expect(isAutoAssignDutiesEnabled({})).toBe(false);
  });

  it("is on when autoAssignDuties true", () => {
    expect(isAutoAssignDutiesEnabled({ autoAssignDuties: true })).toBe(true);
  });

  it("horizon defaults to 7 and clamps", () => {
    expect(autoAssignHorizonDays({})).toBe(7);
    expect(autoAssignHorizonDays({ autoAssignHorizonDays: 14 })).toBe(14);
    expect(autoAssignHorizonDays({ autoAssignHorizonDays: 999 })).toBe(90);
    expect(autoAssignHorizonDays({ autoAssignHorizonDays: -3 })).toBe(0);
  });

  it("parses flags safely", () => {
    expect(parseAutoAssignDutiesFlags("x")).toEqual({});
    expect(parseAutoAssignDutiesFlags({ autoAssignDuties: true, autoAssignHorizonDays: 3 })).toEqual({
      autoAssignDuties: true,
      autoAssignHorizonDays: 3,
    });
  });
});
