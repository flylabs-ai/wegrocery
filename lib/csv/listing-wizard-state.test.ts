import { describe, expect, it } from "vitest";
import type { WizardInspectionResult } from "@/lib/actions/admin-products";
import {
  createListingWizardState,
  getListingSheetDefaults,
  getSuggestedSupplierSelection,
  uniqueProductNames,
} from "./listing-wizard-state";

const inspection: WizardInspectionResult = {
  inspection: {
    sheets: [
      { sheetName: "Products", headerRowIndex: 1, columns: ["Name", "Stock"], rows: [["Apples", "5"], ["Pears", "3"]] },
    ],
    supplierHints: [],
  },
  suppliers: [{ supplierId: "s1", name: "Fruit supplier" }],
  suggestedSupplierId: "s1",
  suggestedMappings: [{ name: 0, maxQuantity: 1, maxPerMember: 2 }],
};

describe("listing wizard state", () => {
  it("starts each open session at the first step with the cycle option defaulted", () => {
    expect(createListingWizardState("cycle-1")).toMatchObject({
      step: 1,
      filename: "",
      sheetIdx: 0,
      supplierMode: "existing",
      addToCycle: true,
      updatePriceOnDup: true,
      computePpk: true,
      replaceSuspectPpk: false,
    });
    expect(createListingWizardState(null).addToCycle).toBe(false);
  });

  it("resets mapping, selected rows, emoji overrides, and suspect-price choice per sheet", () => {
    expect(getListingSheetDefaults(inspection, 0, "cycle-1")).toEqual({
      mapping: { name: 0, maxQuantity: 1, maxPerMember: 2 },
      selectedIndexes: new Set([0, 1]),
      emojiOverrides: {},
      replaceSuspectPpk: false,
    });
  });

  it("drops stock columns when importing without a cycle", () => {
    expect(getListingSheetDefaults(inspection, 0, null).mapping).toEqual({ name: 0 });
  });

  it("preselects a suggested supplier or asks for a new one when none exist", () => {
    expect(getSuggestedSupplierSelection(inspection)).toEqual({ mode: "existing", supplierId: "s1" });
    expect(getSuggestedSupplierSelection({ ...inspection, suggestedSupplierId: null, suppliers: [] })).toEqual({ mode: "new" });
    expect(getSuggestedSupplierSelection({ ...inspection, suggestedSupplierId: null })).toBeNull();
  });

  it("queries saved product emojis once per distinct non-empty name", () => {
    expect(uniqueProductNames(["Apple", "", "Pear", "Apple"])).toEqual(["Apple", "Pear"]);
  });
});
