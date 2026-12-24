import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseWeighedKg, readTypedWeights, saveTypedWeights, weighedLine, weighingDraft } from "./weighing-draft";

vi.mock("@/lib/actions/delivery", () => ({}));

const line = {
  orderLineId: "a", memberName: "Anna", orderedQuantity: 2, orderedTotalCents: 2400, currentTotalCents: 2400,
  unitPriceCents: 1200, weighedKg: null as number | null,
};
const product = { productId: "p", name: "Pumpkin", expectedKg: 1.5, pricePerKg: 8, lines: [line, { ...line, orderLineId: "b", weighedKg: 3.2, currentTotalCents: 2560 }] };

describe("weighings being typed", () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("reads kilos with a comma or a dot", () => {
    expect(["", "1,72", "1.72", "0", ",5", "3."].map(parseWeighedKg)).toEqual([null, 1.72, 1.72, 0, 0.5, 3]);
    for (const wrong of ["1,2345", "-1", "1 kg", "1e2", "12345"]) expect(parseWeighedKg(wrong)).toBeNaN();
  });

  it("shows the live cost, and flags a weight one and a half times what was expected", () => {
    expect(weighedLine(product, line, "3,47")).toMatchObject({ kg: 3.47, costCents: 2776, heavy: false, changed: true });
    expect(weighedLine(product, line, "4,5").heavy).toBe(false);
    expect(weighedLine(product, line, "4,51").heavy).toBe(true);
    expect(weighedLine(product, line, "0")).toMatchObject({ costCents: 0, changed: true });
    expect(weighedLine(product, line, undefined)).toMatchObject({ costCents: 2400, changed: false });
  });

  it("sends only what differs from what is saved", () => {
    expect(weighingDraft([product], { a: "", b: "3,200" }).changes).toEqual([]);
    expect(weighingDraft([product], { a: "3", b: "" }).changes).toEqual([{ orderLineId: "a", kg: 3 }, { orderLineId: "b", kg: null }]);
    expect(weighingDraft([product], { a: "x" })).toMatchObject({ changes: [], invalidLines: new Set(["a"]) });
    expect(weighingDraft([product], { a: "34,7" }).heavy).toEqual([{ product: "Pumpkin", member: "Anna", kg: 34.7 }]);
  });

  it("keeps the typed weights on the device, per cycle, until they are applied", () => {
    saveTypedWeights("c1", { a: "3,4" });
    expect(readTypedWeights("c1")).toEqual({ a: "3,4" });
    expect(readTypedWeights("c2")).toEqual({});
    saveTypedWeights("c1", {});
    expect(store.size).toBe(0);
    localStorage.setItem("wegrocery:weighings:c1", "{broken");
    expect(readTypedWeights("c1")).toEqual({});
  });
});
