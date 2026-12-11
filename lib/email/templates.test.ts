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

describe("notificationEmail sections", () => {
  it("puts the amounts summary and the next steps under the sentence (kit email 2.2)", async () => {
    const { notificationEmail } = await import("./templates");
    const { text } = notificationEmail({
      title: "T",
      body: "The sentence.",
      facts: ["Paid: 10.00"],
      sections: [
        { title: "What you paid", rows: [{ label: "Products", value: "8.00" }, { label: "Fee", value: "2.00" }], total: { label: "Total", value: "10.00" } },
        { title: "Next", bullets: ["One.", null, "Two."] },
        { title: "Empty", bullets: [] },
      ],
    });
    expect(text).toContain("> Paid: 10.00\n\nThe sentence.\n\n## What you paid\n| Products: 8.00\n| Fee: 2.00\n|= Total: 10.00\n\n## Next\n• One.\n• Two.\n\n");
    expect(text).not.toContain("Empty");
  });
});
