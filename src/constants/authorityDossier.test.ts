import { describe, expect, it } from "vitest";
import { isRouteInSessionScope } from "@/constants/authorityDossier";

describe("isRouteInSessionScope", () => {
  it("keeps the Authority page in scope for every session", () => {
    expect(isRouteInSessionScope("/authority", [])).toBe(true);
  });

  it("maps dossier sections to their menus", () => {
    expect(isRouteInSessionScope("/devices", ["bestandsverzeichnis"])).toBe(true);
    expect(isRouteInSessionScope("/training", ["einweisungen"])).toBe(true);
    expect(isRouteInSessionScope("/reprocessing", ["hygiene"])).toBe(true);
    expect(isRouteInSessionScope("/incidents", ["meldewesen"])).toBe(true);
  });

  it("flags menus no scoped section presents", () => {
    expect(isRouteInSessionScope("/training", ["bestandsverzeichnis"])).toBe(false);
    expect(isRouteInSessionScope("/users", ["bestandsverzeichnis", "einweisungen"])).toBe(false);
    expect(isRouteInSessionScope("/today", ["deckblatt"])).toBe(false);
  });

  it("matches nested routes but not lookalike prefixes", () => {
    expect(isRouteInSessionScope("/duties/dguv-determination", ["arbeitsschutz"])).toBe(true);
    expect(isRouteInSessionScope("/devices-archive", ["bestandsverzeichnis"])).toBe(false);
  });

  it("ignores unknown section keys", () => {
    expect(isRouteInSessionScope("/devices", ["not-a-section"])).toBe(false);
  });
});
