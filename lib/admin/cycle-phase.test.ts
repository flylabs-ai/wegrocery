import { describe, expect, it } from "vitest";
import { cycleSteps, cycleTasks, type CycleFacts } from "./cycle-phase";

const now = new Date("2026-10-08T12:00:00Z");
const h = (n: number) => new Date(now.getTime() + n * 3_600_000);
const facts = (over: Partial<CycleFacts>): CycleFacts => ({
  cycleId: "cyc_1",
  title: "Ciclo",
  status: "closed",
  orderOpenAt: null,
  orderCloseAt: h(-48),
  closedAt: h(-24),
  orderMembers: 3,
  supplierSent: false,
  adjusted: false,
  settlementPending: false,
  pickupDate: null,
  pickedUp: 0,
  ...over,
});

describe("cycleSteps", () => {
  it("a planned cycle asks to be opened from its planned day on", () => {
    const planned = (orderOpenAt: Date | null) => facts({ status: "planned", orderOpenAt, orderCloseAt: h(200), closedAt: null });
    // 12:00 UTC is 14:00 in Rome: later today, earlier today, yesterday.
    expect(cycleSteps(planned(h(6)), now)).toEqual(["to_open"]);
    expect(cycleSteps(planned(h(-3)), now)).toEqual(["to_open"]);
    expect(cycleSteps(planned(h(-30)), now)).toEqual(["to_open"]);
    // Tomorrow (Rome) or no opening at all: nothing yet.
    expect(cycleSteps(planned(h(24)), now)).toEqual([]);
    expect(cycleSteps(planned(null), now)).toEqual([]);
  });

  it("with automatic opening, asks only once its day passed and it is still planned, or when its dates are indicative", () => {
    const planned = (orderOpenAt: Date, datesTentative = false) =>
      facts({ status: "planned", orderOpenAt, datesTentative, orderCloseAt: h(200), closedAt: null });
    // 12:00 UTC is 14:00 in Rome: today, yesterday.
    expect(cycleSteps(planned(h(-3)), now, true)).toEqual([]);
    expect(cycleSteps(planned(h(-30)), now, true)).toEqual(["to_open"]);
    expect(cycleSteps(planned(h(-3), true), now, true)).toEqual(["to_open"]);
  });

  it("puts a planned cycle due to open right after an overdue one, with the hours it is late", () => {
    const tasks = cycleTasks(
      [
        facts({ cycleId: "send", supplierSent: false }),
        facts({ cycleId: "plan", status: "planned", orderOpenAt: h(-5), orderCloseAt: h(100), closedAt: null }),
        facts({ cycleId: "late", status: "open", orderCloseAt: h(-2), closedAt: null }),
      ],
      now,
    );
    expect(tasks.map((x) => x.cycleId)).toEqual(["late", "plan", "send"]);
    expect(tasks[1].hours).toBe(5);
    const today = cycleTasks([facts({ cycleId: "plan", status: "planned", orderOpenAt: h(3), orderCloseAt: h(100), closedAt: null })], now);
    expect(today[0].hours).toBeNull();
  });

  it("a planned cycle with no products asks for them on its day, automatic opening or not", () => {
    const empty = (orderOpenAt: Date) => facts({ status: "planned", orderOpenAt, orderCloseAt: h(200), closedAt: null, productCount: 0 });
    for (const auto of [false, true]) {
      expect(cycleSteps(empty(h(-3)), now, auto)).toEqual(["to_fill"]);
      expect(cycleSteps(empty(h(-30)), now, auto)).toEqual(["to_fill"]);
      expect(cycleSteps(empty(h(24)), now, auto)).toEqual([]);
    }
    expect(cycleSteps({ ...empty(h(-3)), productCount: 2 }, now)).toEqual(["to_open"]);
  });

  it("a draft asks for nothing, even past its deadline", () => {
    expect(cycleSteps(facts({ status: "draft", orderCloseAt: h(-5), closedAt: null, productCount: 0 }), now)).toEqual([]);
  });

  it("an open cycle past its deadline must be closed", () => {
    expect(cycleSteps(facts({ status: "open", orderCloseAt: h(-5), closedAt: null }), now)).toEqual(["overdue"]);
    expect(cycleSteps(facts({ status: "open", orderCloseAt: h(5), closedAt: null }), now)).toEqual([]);
    expect(cycleSteps(facts({ status: "open", orderCloseAt: null, closedAt: null }), now)).toEqual([]);
  });

  it("asks to complete regardless of supplier mail, individual corrections or age", () => {
    for (const supplierSent of [false, true]) {
      expect(cycleSteps(facts({ supplierSent, adjusted: true, closedAt: h(-800) }), now)).toEqual(["complete"]);
    }
  });

  it("waits for pickup but flags tentative dates", () => {
    expect(cycleSteps(facts({ pickupDate: h(1) }), now)).toEqual([]);
    expect(cycleSteps(facts({ pickupDate: h(1), pickupTentative: true }), now)).toEqual(["to_confirm_pickup"]);
    expect(cycleSteps(facts({ pickupDate: now }), now)).toEqual(["complete"]);
    expect(cycleSteps(facts({ pickupDate: h(-20), lastPickupDate: h(4) }), now)).toEqual([]);
    // Everyone collected early: nothing to wait for.
    expect(cycleSteps(facts({ pickupDate: h(1), pickupTentative: true, pickedUp: 3 }), now)).toEqual(["complete"]);
  });

  it("shows missing marks without forcing individual registration", () => {
    const [task] = cycleTasks([facts({ pickedUp: 1, card: true })], now);
    expect(task.steps).toEqual(["complete"]);
    expect(task).toMatchObject({ toCollect: 2, pickedUp: 1, card: true });
  });

  it("keeps settlement visible for completed, historical, empty and cancelled cycles", () => {
    for (const state of [{ completed: true }, { legacy: true }, { orderMembers: 0 }, { status: "cancelled" }]) {
      expect(cycleSteps(facts(state), now)).toEqual([]);
      expect(cycleSteps(facts({ ...state, settlementPending: true }), now)).toEqual(["to_settle"]);
    }
  });

  it("prioritises pending accounts and sorts deliveries by latest close", () => {
    const tasks = cycleTasks([facts({ cycleId: "older", closedAt: h(-72) }), facts({ cycleId: "newer" }),
      facts({ cycleId: "card", settlementPending: true })], now);
    expect(tasks.map((t) => t.cycleId)).toEqual(["card", "newer", "older"]);
  });
});
