import { describe, expect, test } from "vitest";
import { supplierBesideTitle, titleMentionsSupplier } from "./supplier-in-title";

describe("titleMentionsSupplier", () => {
  test("finds the name whatever the case, accents and punctuation", () => {
    expect(titleMentionsSupplier("Miele (Biella) - APICOLTURA BOSCHETTI - Dic. 2026", "Apicoltura Boschetti")).toBe(true);
    expect(titleMentionsSupplier("Uova Cascina Losetta dicembre 2026", "Cascina  Losetta")).toBe(true);
    expect(titleMentionsSupplier("Caffè Né-Né, novembre", "Caffe ne ne")).toBe(true);
  });

  test("a name inside another word does not count", () => {
    expect(titleMentionsSupplier("Formaggi Elvorio", "Elvo")).toBe(false);
    expect(titleMentionsSupplier("Verdura settimana 50", "Cascina Fiorita")).toBe(false);
  });

  test("no supplier, nothing to find", () => {
    expect(titleMentionsSupplier("Agrumi", null)).toBe(false);
    expect(titleMentionsSupplier("Agrumi", "  ")).toBe(false);
  });
});

describe("supplierBesideTitle", () => {
  test("null when the title says it, the name otherwise", () => {
    expect(supplierBesideTitle("Tonno - NONNO NANNI", "Nonno Nanni")).toBeNull();
    expect(supplierBesideTitle("Verdura settimana 50", " Cascina Fiorita ")).toBe("Cascina Fiorita");
    expect(supplierBesideTitle("Verdura", null)).toBeNull();
  });
});
