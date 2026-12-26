import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { DEMO_LOGIN_EMAILS } from "@/lib/auth/plugins";
import { getDb } from "@/lib/db/client";
import { prepareTourStep } from "@/lib/demo/restore";
import { DEMO_DELIVERY_CYCLE_ID, DEMO_OPEN_CYCLE_ID } from "@/lib/demo/tour";
import { describeDb, testSql as sql } from "./fixtures";

// The demo's shared state after other visitors have been there. The test
// database may be a copy of the demo or hold no demo data: what the test
// writes or changes goes back at the end.
describeDb("the guided tour on a demo others have used", () => {
  const LIKE = `${DEMO_OPEN_CYCLE_ID}%`;
  const made: string[] = [];
  let before: { cycle_id: string }[] = [];
  let member = "";
  const start = () => prepareTourStep(getDb(), 0, "en", new Date());
  const idOf = (href: string) => href.split("=").pop()!;
  const ordered = async (cycleId: string) => (await sql`SELECT 1 FROM orders WHERE cycle_id = ${cycleId} AND member_id = ${member}`).length;
  const order = (cycleId: string, minutesAgo: number) => sql`
    INSERT INTO orders (order_line_id, cycle_id, member_id, product_id, quantity, unit_price_snapshot, line_total, updated_at)
    SELECT 'int_tour_order', cycle_id, ${member}, product_id, 1, unit_price, unit_price, now() - make_interval(mins => ${minutesAgo})
    FROM products WHERE cycle_id = ${cycleId} ORDER BY product_id LIMIT 1`;

  beforeAll(async () => {
    before = (await sql`SELECT cycle_id FROM order_cycles WHERE cycle_id LIKE ${LIKE} AND status = 'open'`) as typeof before;
    for (const [role, email] of [["admin", DEMO_LOGIN_EMAILS.admin], ["utenti", DEMO_LOGIN_EMAILS.user]]) {
      const id = `int_tour_${role}`;
      const added = await sql`INSERT INTO members (member_id, full_name, email, role, active, created_at, updated_at)
        VALUES (${id}, ${id}, ${email}, ${role}, true, now(), now()) ON CONFLICT DO NOTHING RETURNING member_id`;
      if (added.length) made.push(id);
    }
    member = (await sql`SELECT member_id FROM members WHERE email = ${DEMO_LOGIN_EMAILS.user}`)[0].member_id;
  });
  beforeEach(async () => {
    await sql`UPDATE order_cycles SET status = 'closed' WHERE cycle_id LIKE ${LIKE} AND status = 'open'`;
  });
  afterAll(async () => {
    const kept = before.map((c) => c.cycle_id);
    await sql`DELETE FROM orders WHERE order_line_id = 'int_tour_order'`;
    await sql`DELETE FROM orders WHERE order_line_id LIKE ${`ord_${LIKE}`} AND cycle_id <> ALL(${kept})`;
    await sql`DELETE FROM products WHERE product_id LIKE ${`prd_${LIKE}`} AND cycle_id <> ALL(${kept})
      AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.product_id = products.product_id)`;
    await sql`DELETE FROM order_cycles c WHERE cycle_id LIKE ${LIKE} AND cycle_id <> ALL(${kept})
      AND NOT EXISTS (SELECT 1 FROM products p WHERE p.cycle_id = c.cycle_id)`;
    await sql`UPDATE order_cycles SET status = 'open' WHERE cycle_id = ANY(${kept})`;
    await sql`DELETE FROM members WHERE member_id = ANY(${made})`;
  });

  it("opens a new cycle when the last one was closed, once for two visitors together", async () => {
    const ledger = () => sql`SELECT count(*)::int AS n FROM ledger_entries`;
    const [{ n: rows }] = await ledger();
    const [a, b] = await Promise.all([start(), start()]);
    expect(a).toBe(b);
    const [cycle] = await sql`SELECT status, order_close_at > now() AS future FROM order_cycles WHERE cycle_id = ${idOf(a)}`;
    expect(cycle).toEqual({ status: "open", future: true });
    expect((await sql`SELECT 1 FROM products WHERE cycle_id = ${idOf(a)} AND active`).length).toBeGreaterThan(10);
    expect(await ordered(idOf(a))).toBe(0);
    // Found again, not made again; the admin's step opens the same one.
    expect(await start()).toBe(a);
    expect(idOf(await prepareTourStep(getDb(), 2, "en", new Date()))).toBe(idOf(a));
    expect((await ledger())[0].n).toBe(rows);
  });

  it("takes away the last visitor's order, not the one of a visitor still there", async () => {
    const cycleId = idOf(await start());
    await order(cycleId, 3);
    await start();
    expect(await ordered(cycleId)).toBe(1);
    await sql`UPDATE orders SET updated_at = now() - interval '11 minutes' WHERE order_line_id = 'int_tour_order'`;
    await start();
    expect(await ordered(cycleId)).toBe(0);
  });

  it("does not order in a cycle left without products", async () => {
    const cycleId = idOf(await start());
    await sql`UPDATE products SET active = false WHERE cycle_id = ${cycleId}`;
    expect(idOf(await start())).not.toBe(cycleId);
    await sql`UPDATE products SET active = true WHERE cycle_id = ${cycleId}`;
  });

  it("gives back a profile someone switched off", async () => {
    await sql`UPDATE members SET active = false WHERE member_id = ${member}`;
    await start();
    expect((await sql`SELECT active, role FROM members WHERE member_id = ${member}`)[0]).toEqual({ active: true, role: "utenti" });
  });

  it("shows the summary of a cycle that is still closed", async () => {
    const cycleId = idOf(await prepareTourStep(getDb(), 3, "en", new Date()));
    const [row] = await sql`SELECT status FROM order_cycles WHERE cycle_id = ${cycleId}`;
    if (row) expect(row.status).toBe("closed");
    else expect(cycleId).toBe(DEMO_DELIVERY_CYCLE_ID);
  });
});
