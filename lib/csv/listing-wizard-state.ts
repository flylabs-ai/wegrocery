import type { WizardInspectionResult } from "@/lib/actions/admin-products";
import { STOCK_FIELDS, type TargetField } from "./header-heuristics";

export type ListingWizardStep = 1 | 2 | 3;

export type ListingWizardState = {
  step: ListingWizardStep;
  filename: string;
  inspection: WizardInspectionResult | null;
  sheetIdx: number;
  supplierMode: "existing" | "new";
  existingSupplierId: string;
  newSupplierName: string;
  mapping: Partial<Record<TargetField, number>>;
  selectedIndexes: Set<number>;
  emojiOverrides: Record<number, string>;
  addToCycle: boolean;
  updatePriceOnDup: boolean;
  computePpk: boolean;
  replaceSuspectPpk: boolean;
};

export function createListingWizardState(cycleId?: string | null): ListingWizardState {
  return {
    step: 1,
    filename: "",
    inspection: null,
    sheetIdx: 0,
    supplierMode: "existing",
    existingSupplierId: "",
    newSupplierName: "",
    mapping: {},
    selectedIndexes: new Set(),
    emojiOverrides: {},
    addToCycle: !!cycleId,
    updatePriceOnDup: true,
    computePpk: true,
    replaceSuspectPpk: false,
  };
}

export function getListingSheetDefaults(
  result: WizardInspectionResult,
  sheetIdx: number,
  cycleId?: string | null,
): Pick<ListingWizardState, "mapping" | "selectedIndexes" | "emojiOverrides" | "replaceSuspectPpk"> {
  const suggested = { ...(result.suggestedMappings[sheetIdx] ?? {}) };
  if (!cycleId) for (const field of STOCK_FIELDS) delete suggested[field];
  const sheet = result.inspection.sheets[sheetIdx];

  return {
    mapping: suggested,
    selectedIndexes: new Set(sheet.rows.map((_, index) => index)),
    emojiOverrides: {},
    replaceSuspectPpk: false,
  };
}

export function getSuggestedSupplierSelection(
  result: WizardInspectionResult,
): { mode: "existing"; supplierId: string } | { mode: "new" } | null {
  if (result.suggestedSupplierId) return { mode: "existing", supplierId: result.suggestedSupplierId };
  if (result.suppliers.length === 0) return { mode: "new" };
  return null;
}

export function uniqueProductNames(names: readonly string[]): string[] {
  return Array.from(new Set(names.filter(Boolean)));
}
