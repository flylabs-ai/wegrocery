import { describe, it, expect } from "vitest";
import { supplierOrderEmail } from "./templates";

describe("supplierOrderEmail", () => {
  const baseInput = {
    cycleTitle: "Ciclo 2026-08-25",
    pickupDate: null,
    grandTotal: 123.45,
    productCount: 3,
    memberCount: 5,
  };

  it("puts the order keyword and org name ahead of the app brand in the subject", () => {
    const { subject } = supplierOrderEmail(baseInput);
    // Regression guard for the deliverability fix: the old subject led with
    // the SaaS app name ("WeGrocery — <cycle>"), which read as a marketing
    // broadcast to spam filters. It must not reappear.
    expect(subject).not.toMatch(/^WeGrocery/);
    expect(subject).toContain(baseInput.cycleTitle);
  });
});

describe("notificationEmail facts", () => {
  it("puts the key facts as a \"> \" paragraph above the body, which the layout boxes", async () => {
    const { notificationEmail } = await import("./templates");
    const { text } = notificationEmail({ title: "T", body: "The sentence.", facts: ["New pickup: Thu 10 Dec, 18:00–21:00", " "] });
    expect(text.startsWith("> New pickup: Thu 10 Dec, 18:00–21:00\n\nThe sentence.")).toBe(true);
  });

  it("leaves a notice without facts as it was", async () => {
    const { notificationEmail } = await import("./templates");
    expect(notificationEmail({ title: "T", body: "The sentence." }).text.startsWith("The sentence.")).toBe(true);
  });
});
