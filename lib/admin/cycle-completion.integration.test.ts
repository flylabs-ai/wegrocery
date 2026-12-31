import { afterAll, expect, it } from "vitest";
import { getAllCycles } from "@/lib/db/queries";
import { getDb } from "@/lib/db/client";
import { describeDb, makeScope } from "@/test/int/fixtures";
import { recordDecision, type Decision } from "./cycle-completion";

describeDb("cycle completion", () => {
  const scope = makeScope("completion");
  afterAll(() => scope.cleanup());
  async function review(id: string) {
    const [row] = await scope.sql`SELECT xmin::text AS revision FROM order_cycles WHERE cycle_id = ${id}`;
    return { id, revision: String(row.revision) };
  }
  const save = (d: Decision) => recordDecision(getDb(), d, "int-test", ["utenti", "attivi", "admin"]);

  it("one confirmation checks delivery and pickups, never charges, never fabricates pickup marks, reopens for correction only", async () => {
    await scope.createMember();
    const { cycleId } = await scope.createCycle("one", { products: [] });
    await scope.sql`UPDATE order_cycles SET status = 'closed' WHERE cycle_id = ${cycleId}`;
    const items = [await review(cycleId)];
    expect((await getAllCycles(1000)).find(c => c.cycleId === cycleId)?.revision).toBe(items[0].revision);
    expect(await save({ action: "finish", items })).toBe(false);
    expect(await save({ action: "finish", items, collected: true })).toBe(false);
    expect(await save({ action: "finish", items, collected: true, checked: true })).toBe(true);
    // The same page confirmed twice: the second changes nothing.
    expect(await save({ action: "finish", items, collected: true, checked: true })).toBe(false);
    const [done] = await scope.sql`SELECT completed_at IS NOT NULL AS done, delivery_verified_at IS NOT NULL AS checked FROM order_cycles WHERE cycle_id = ${cycleId}`;
    expect(done).toEqual({ done: true, checked: true });
    expect(await save({ action: "reopen", items: [await review(cycleId)] })).toBe(true);
    const [row] = await scope.sql`SELECT status, completed_at, delivery_verified_at FROM order_cycles WHERE cycle_id = ${cycleId}`;
    expect(row).toEqual({ status: "closed", completed_at: null, delivery_verified_at: null });
    expect(await scope.sql`SELECT * FROM cycle_pickups WHERE cycle_id = ${cycleId}`).toHaveLength(0);
    expect(await scope.sql`SELECT * FROM ledger_entries WHERE cycle_id = ${cycleId}`).toHaveLength(0);
    expect(await scope.sql`SELECT * FROM audit_log WHERE entity_id = ${cycleId} AND action LIKE 'cycle_delivery_%'`).toHaveLength(2);
  });

  it("requires both attestations and rejects a stale or unauthorized historical batch in full", async () => {
    const ids = await Promise.all(["a", "b"].map(async name => (await scope.createCycle(name, { products: [] })).cycleId));
    for (const id of ids) await scope.sql`UPDATE order_cycles SET status = 'closed', delivery_legacy = true, access_level = 'admin' WHERE cycle_id = ${id}`;
    const items = await Promise.all(ids.map(review));
    const batch: Decision = { action: "history", items, collected: true, checked: true };
    expect(await save({ ...batch, checked: false })).toBe(false);
    expect(await recordDecision(getDb(), batch, "int-test", ["utenti"])).toBe(false);
    expect(await save({ action: "external", items: [items[0]] })).toBe(true);
    expect(await save(batch)).toBe(false);
    expect(await save({ ...batch, items: [await review(ids[0]), items[1]] })).toBe(true);
  });
});
