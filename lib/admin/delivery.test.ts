import { describe, expect, it } from "vitest";
import { planDelivery, planDeliveryUndo, undoableDeliveryId, type DeliveryState } from "./delivery";

function state(): DeliveryState {
  const line = {
    orderLineId: "first",
    productId: "apples",
    productName: "Apples",
    unit: "kg",
    memberId: "person",
    memberName: "Member",
    orderedQuantity: 2,
    orderedTotalCents: 500,
    unitPriceCents: 250,
    actualQuantity: null,
    actualTotalCents: null,
    revision: "1",
  };
  return {
    cycleId: "cycle",
    title: "Apples",
    status: "closed",
    accessLevel: "admin",
    paymentMode: "wallet",
    completed: false,
    revision: "1",
    lines: [line, { ...line, orderLineId: "second", productId: "pears", actualQuantity: 1, actualTotalCents: 250 }],
    fees: [{ entryId: "shipping", memberId: "person", cents: -100 }],
    latestAdjustment: null,
  };
}

const missing = { orderLineId: "first", actualQuantity: 0, actualTotalCents: 0 };
const partial = { orderLineId: "second", actualQuantity: 1.2, actualTotalCents: 300 };

describe("delivery adjustments", () => {
  it("includes shipping in the preview and nets missing and partial lines into one member credit", () => {
    const delivery = state();
    const result = planDelivery(delivery, [partial, missing]);
    expect(result).toMatchObject({ preview: {
      affectedOrders: 1, affectedLines: 2, creditCents: 450, chargeCents: 0,
      members: [{ previousTotalCents: 850, nextTotalCents: 400, deltaCents: 450 }],
    } });
    expect(result).toEqual(planDelivery(delivery, [missing, partial]));
    const changed = { ...delivery, revision: "2" };
    expect(planDelivery(changed, [missing, partial])).not.toEqual(result);
  });

  it("rejects contradictions, excess quantity, unknown lines and duplicate IDs", () => {
    for (const changes of [
      [{ ...missing, actualTotalCents: 100 }],
      [{ ...missing, actualQuantity: 2.001 }],
      [{ ...missing, actualQuantity: 0.0001 }],
      [{ ...missing, actualQuantity: 1, actualTotalCents: 501 }],
      [{ ...missing, orderLineId: "unknown" }],
      [missing, missing],
    ]) {
      expect(planDelivery(state(), changes)).toEqual({ ok: false, error: "invalid" });
    }
  });

  it("guards the cycle mode and restores exactly the previous actual fields on undo", () => {
    const delivery = state();
    expect(planDelivery({ ...delivery, completed: true }, [missing])).toEqual({ ok: false, error: "unavailable" });
    expect(planDelivery({ ...delivery, paymentMode: "per_order" }, [missing])).toEqual({ ok: false, error: "unavailable" });
    const result = planDelivery(delivery, [missing, partial]);
    if ("error" in result) throw new Error("Expected a plan");
    for (const [index, line] of delivery.lines.entries()) {
      Object.assign(line, result.changes[index].after);
      line.revision = "adjusted";
    }
    delivery.latestAdjustment = {
      id: "adjustment",
      action: "cycle_delivery_adjusted",
      payload: { lineRevision: "adjusted", changes: result.changes },
    };
    expect(planDeliveryUndo(delivery, "adjustment")).toMatchObject({
      preview: { chargeCents: 450, creditCents: 0 },
      changes: [
        { after: { actualQuantity: null, actualTotalCents: null } },
        { after: { actualQuantity: 1, actualTotalCents: 250 } },
      ],
    });
    delivery.lines[1].revision = "edited again";
    expect(undoableDeliveryId(delivery)).toBeNull();
  });
});
