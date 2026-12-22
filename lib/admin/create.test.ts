import { describe, expect, it } from "vitest";
import { adminCreate, adminHref } from "./nav";

describe("adminCreate", () => {
  it("opens the form of the section on screen", () => {
    expect(adminCreate("ciclo", null, "admin")?.href).toBe(adminHref("ciclo", null, { new: "1" }));
    expect(adminCreate("soci", null, "admin")?.href).toBe(adminHref("soci", null, { new: "1" }));
    expect(adminCreate("catalogo", "fornitori", "admin")?.href).toBe(adminHref("catalogo", "fornitori", { new: "1" }));
  });

  it("offers nothing where there is no single action, or the referent may not", () => {
    expect(adminCreate("cassa", null, "admin")).toBeNull();
    expect(adminCreate("statistiche", null, "admin")).toBeNull();
    expect(adminCreate("soci", null, "referent")).toBeNull();
  });

  it("never carries its own plus sign: the header draws the icon", () => {
    for (const s of ["ciclo", "soci"] as const) expect(adminCreate(s, null, "admin")!.label).not.toMatch(/^\+/);
    expect(adminCreate("catalogo", "fornitori", "admin")!.label).not.toMatch(/^\+/);
  });
});
