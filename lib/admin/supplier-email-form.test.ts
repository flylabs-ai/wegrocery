import { describe, expect, it } from "vitest";
import { supplierEmailFormValues } from "./supplier-email-form";

describe("supplierEmailFormValues", () => {
  it("maps the saved recipient fields into the email form", () => {
    expect(supplierEmailFormValues({
      to: "supplier@example.test",
      from: "orders@example.test",
      cc: ["one@example.test", "two@example.test"],
      subject: "Weekly order",
    })).toEqual({
      to: "supplier@example.test",
      from: "orders@example.test",
      cc: "one@example.test, two@example.test",
      subject: "Weekly order",
    });
  });

  it("leaves the CC field empty when there are no saved recipients", () => {
    expect(supplierEmailFormValues({ to: "", from: "", cc: [], subject: "" }).cc).toBe("");
  });
});
