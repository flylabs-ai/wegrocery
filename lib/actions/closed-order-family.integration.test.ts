import { holdMemberLock } from "@/test/int/member-lock.mjs";
import { afterAll, expect, it, vi } from "vitest";
import { applyBalanceCredit } from "@/lib/payments/balance-due";
import { applyOrderCredit } from "@/lib/payments/order-credit";
import { getDb } from "@/lib/db/client";
import { mergeMembers } from "@/lib/members/merge-store";
import { describeDb, makeScope, rawClient } from "@/test/int/fixtures";
import ExcelJS from "exceljs";
import { buildSupplierDistinta } from "@/lib/csv/distinta-builder";
import { previewSettlement, settleCycle } from "@/lib/payments/settlement-store";
import { upsertStripeRefund } from "@/lib/payments/refund-store";
import { INVARIANT_CHECKS } from "@/lib/invariants";
import { adminUpdateLedgerEntry, adminDeleteLedgerEntry, adminApplyDistintaImport, adminCancelClosedCycle, adminUpdateCycle, adminUpdateOrderLineActuals, adminEditClosedOrder } from "./admin";
import { applyCycleDelivery, previewCycleDelivery, previewCycleDeliveryUndo, undoCycleDelivery } from "./delivery";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({
  requireAdmin: async () => ({ access: "admin", email: "int-test@example.invalid" }),
  requireOrderManager: async () => ({ access: "admin", email: "int-test@example.invalid" }),
}));
vi.mock("@/lib/email/resend", () => ({ sendMail: async () => ({}), sendMailBatch: async () => ({}) }));
vi.mock("@/lib/push/notification-queue", () => ({ pushNotices: vi.fn() }));

describeDb("closed orders after joining a family", () => {
  const scope = makeScope("closed_family");
  const { sql } = scope;
  afterAll(() => scope.cleanup());

  async function closedOrder(name: string, shipping = 0, paymentMode: "wallet" | "per_order" = "wallet") {
    const [holder, person, { cycleId, productIds: [productId] }] = await Promise.all([
      scope.createExtraMember(name + "_holder"),
      scope.createExtraMember(name + "_person"),
      scope.createCycle(name, { paymentMode, shippingCostPerMember: shipping || null, products: [{ name: "Rice", unitPrice: 5 }] }),
    ]);
    const orderLineId = scope.id(name + "_line");
    await sql`INSERT INTO orders (order_line_id, cycle_id, member_id, product_id, quantity, unit_price_snapshot, line_total, updated_at)
      VALUES (${orderLineId}, ${cycleId}, ${person}, ${productId}, 2, 5, 10, now())`;
    await scope.addLedger(name, person, "order_charge", -10, cycleId);
    if (shipping) await scope.addLedger(name + "_ship", person, "shipping_charge", -shipping, cycleId);
    await sql`UPDATE order_cycles SET closed_at = now(), status = 'closed' WHERE cycle_id = ${cycleId}`;

    async function join(transferCents = -1000 - shipping * 100, to = holder) {
      const inviteId = scope.id(name + "_invite_" + to);
      await sql`INSERT INTO family_invites (invite_id, account_id, member_id, invited_by, created_at, expires_at)
        VALUES (${inviteId}, ${to}, ${person}, 'int-test@example.invalid', now(), now() + interval '7 days')`;
      const { result } = await mergeMembers(getDb(), {
        survivorId: to, absorbedId: person, actingMemberId: person,
        adminEmail: "int-test@example.invalid", mode: "link", inviteId,
      });
      expect(result).toMatchObject({ transferCents });
    }

    async function check(expectedBalance: number, notices: number) {
      const [row] = await sql`SELECT
        sum(amount) FILTER (WHERE member_id = ${person})::float8 AS personal,
        sum(amount) FILTER (WHERE member_id = ${holder})::float8 AS family,
        (SELECT member_id FROM orders WHERE order_line_id = ${orderLineId}) AS owner,
        (SELECT count(*)::int FROM notifications WHERE cycle_id = ${cycleId} AND member_id = ${holder}) AS notices
        FROM ledger_entries WHERE member_id IN (${person}, ${holder})`;
      expect(row).toEqual({ personal: 0, family: expectedBalance, owner: person, notices });
    }

    async function balances(expected: number, notices = 1) {
      const [row] = await sql`SELECT
        coalesce(sum(amount) FILTER (WHERE member_id = ${person}),0)::float8 AS personal,
        coalesce(sum(amount) FILTER (WHERE member_id = ${holder}),0)::float8 AS family,
        (SELECT count(*)::int FROM notifications WHERE member_id = ${holder}) AS notices
        FROM ledger_entries WHERE member_id IN (${person}, ${holder})`;
      expect(row).toEqual({ personal: 0, family: expected, notices });
      // Read only, so all at once: one wait on Neon instead of four.
      const [ids, ...found] = await Promise.all([
        sql`SELECT entry_id FROM ledger_entries WHERE cycle_id = ${cycleId}`,
        ...INVARIANT_CHECKS.filter(c => ["household_member_empty", "merged_member_empty", "reversal_pairs"].includes(c.name))
          .map(async invariant => (await getDb().execute(invariant.query)).rows),
      ]);
      expect(found).toHaveLength(3);
      for (const rows of found) {
        expect(rows.filter(r => r.id === person || r.id === holder || ids.some(e => e.entry_id === r.id))).toEqual([]);
      }
    }
    const leave = () => sql`UPDATE members SET household_of = NULL WHERE member_id = ${person}`;
    // The nightly check: what the app charged still adds up to the orders.
    async function amountsMatch() {
      const { rows } = await getDb().execute<{ id: string }>(INVARIANT_CHECKS.find(c => c.name === "closed_cycle_amount")!.query);
      expect(rows.filter(r => r.id.startsWith(cycleId + ":"))).toEqual([]);
    }
    return { amountsMatch, cycleId, person, holder, productId, orderLineId, join, check, balances, leave };
  }

  it.each(["actuals", "cancel", "shipping", "edit", "sheet", "merge", "zero", "left"])("routes %s to the first responsible account", async (kind) => {
    const s = await closedOrder("route_" + kind, ["shipping", "edit"].includes(kind) ? 2 : 0);
    if (kind === "merge") {
      const result = await mergeMembers(getDb(), { survivorId: s.holder, absorbedId: s.person,
        actingMemberId: null, adminEmail: "int-test@example.invalid" });
      expect(result.decision.ok).toBe(true);
    } else {
      if (kind === "zero") await scope.addLedger("paid", s.person, "topup", 10, null);
      await s.join(kind === "zero" ? 0 : undefined);
      if (kind === "left" || kind === "zero") {
        await s.leave();
        await s.join(0, await scope.createExtraMember(kind + "_second"));
      }
    }
    if (kind === "cancel") {
      const cancel = () => adminCancelClosedCycle(s.cycleId, { refundShipping: true, reason: "test" });
      expect(await cancel()).toMatchObject({ refundedMembers: 1 });
      expect(await cancel()).toHaveProperty("error");
    } else if (kind === "shipping") {
      await adminUpdateCycle(s.cycleId, { shippingMode: "fixed_per_member", shippingCostPerMember: "3" });
    } else if (kind === "edit") {
      await adminEditClosedOrder({ cycleId: s.cycleId, memberId: s.person,
        baseline: [{ productId: s.productId, quantity: 2 }], lines: [] });
    } else if (kind === "sheet") {
      const book = new ExcelJS.Workbook();
      await book.xlsx.load((await buildSupplierDistinta(s.cycleId)).content as never);
      let row = 0, column = 0;
      book.getWorksheet("_meta")!.eachRow(r => {
        if (r.getCell(4).value === s.productId) row = Number(r.getCell(2).value);
        if (r.getCell(4).value === s.person) column = Number(r.getCell(3).value);
      });
      book.getWorksheet("Distinta")!.getCell(row, column).value = 7;
      const shippingRow = Number(book.getWorksheet("_meta")!.getCell("B8").value);
      book.getWorksheet("Distinta")!.getCell(shippingRow, column).value = 1;
      const fileBase64 = Buffer.from(await book.xlsx.writeBuffer()).toString("base64");
      await adminApplyDistintaImport({ cycleId: s.cycleId, fileBase64, fileName: "order.xlsx" });
    } else {
      const update = () => adminUpdateOrderLineActuals({ orderLineId: s.orderLineId, actualQuantity: "0", actualLineTotal: "0" });
      await update();
      await update();
    }
    await s.balances(kind === "zero" ? 10 : kind === "shipping" ? -13 : kind === "sheet" ? -8 : 0);
    await s.amountsMatch();
  });

  it("keeps an order placed by an existing household on its own account", async () => {
    const s = await closedOrder("existing");
    const linked = await scope.createExtraMember("linked");
    await sql`UPDATE members SET household_of = ${s.person} WHERE member_id = ${linked}`;
    await adminUpdateOrderLineActuals({ orderLineId: s.orderLineId, actualQuantity: "0", actualLineTotal: "0" });
    const [row] = await sql`SELECT sum(amount)::float8 AS balance,
      count(*) FILTER (WHERE member_id = ${linked})::int AS linked FROM ledger_entries WHERE cycle_id = ${s.cycleId}`;
    expect(row).toEqual({ balance: 0, linked: 0 });
    await sql`UPDATE members SET household_of = NULL WHERE member_id = ${linked}`;
  });

  it.each(["edit", "delete"])("routes a manual %s of a cycle correction after transfer", async (action) => {
    const s = await closedOrder("manual_" + action);
    const id = "old_" + action;
    await scope.addLedger(id, s.person, "correction", 2, s.cycleId);
    await s.join(-800);
    const [original] = await sql`SELECT entry_id FROM ledger_entries WHERE cycle_id = ${s.cycleId} AND type = 'correction'`;
    const change = () => action === "edit" ? adminUpdateLedgerEntry(original.entry_id, { amount: 3, note: "test" })
      : adminDeleteLedgerEntry(original.entry_id);
    expect(await change()).toEqual({});
    expect(await change()).toHaveProperty("error");
    await s.balances(action === "edit" ? -7 : -10);
  });

  it.each(["removed", "tied"])("follows a transfer even with %s audit", async (mode) => {
    const s = await closedOrder(mode);
    await s.join();
    await s.leave();
    if (mode === "removed") await sql`DELETE FROM audit_log WHERE entity_id = ${s.holder}`;
    else await sql`UPDATE audit_log SET created_at=(SELECT min(created_at) FROM ledger_entries WHERE cycle_id=${s.cycleId})
      WHERE entity_id=${s.holder}`;
    await adminUpdateOrderLineActuals({ orderLineId: s.orderLineId, actualQuantity: null, actualLineTotal: "8" });
    await s.balances(-8);
    await s.amountsMatch();
  });

  it("reverses a legacy correction posted after the transfer on the hidden member", async () => {
    const s = await closedOrder("legacy");
    await s.join();
    await scope.addLedger("hidden", s.person, "correction", 2, s.cycleId);
    const [entry] = await sql`SELECT entry_id FROM ledger_entries WHERE cycle_id=${s.cycleId} AND type='correction'`;
    expect(await adminDeleteLedgerEntry(entry.entry_id)).toEqual({});
    await s.balances(-10, 0);
  });

  it("edits a legacy hidden correction and reverses the replacement once", async () => {
    const s = await closedOrder("legacyedit");
    await s.join();
    await scope.addLedger("hiddenedit", s.person, "correction", 2, s.cycleId);
    const [e] = await sql`SELECT entry_id FROM ledger_entries WHERE cycle_id=${s.cycleId} AND type='correction'`;
    expect(await adminUpdateLedgerEntry(e.entry_id, { amount: 3, note: "test" })).toEqual({});
    await s.balances(-7);
    const [r] = await sql`SELECT entry_id FROM ledger_entries WHERE replaces=${e.entry_id}`;
    expect(await adminDeleteLedgerEntry(r.entry_id)).toEqual({});
    expect(await adminDeleteLedgerEntry(r.entry_id)).toHaveProperty("error");
    await s.balances(-10, 2);
  });

  it("protects both halves of a shipping redistribution", async () => {
    const s = await closedOrder("protected", 2);
    await s.join();
    await adminUpdateCycle(s.cycleId, { shippingMode: "fixed_per_member", shippingCostPerMember: "3" });
    const entries = await sql`SELECT entry_id FROM ledger_entries WHERE cycle_id=${s.cycleId} AND type='correction'`;
    expect(entries).toHaveLength(2);
    for (const e of entries) {
      expect(await adminDeleteLedgerEntry(e.entry_id)).toHaveProperty("error");
      expect(await adminUpdateLedgerEntry(e.entry_id, { amount: 2, note: "test" })).toHaveProperty("error");
    }
    await s.balances(-13);
  });

  it("charges a forgotten new order to the person after leaving", async () => {
    const s = await closedOrder("forgot", 2);
    const other = await scope.createExtraMember("otherBuyer");
    await sql`UPDATE members SET household_of=${s.holder} WHERE member_id=${other}`;
    await sql`INSERT INTO audit_log(audit_id,user_email,action,entity_type,entity_id,payload_json,created_at)
      VALUES (${scope.id("forgotjoin")},'test','join_family','member',${s.holder},
      ${JSON.stringify({ absorbed: { memberId: other } })},now())`;
    await sql`UPDATE members SET household_of=NULL WHERE member_id=${other}`;
    const result = await adminEditClosedOrder({cycleId:s.cycleId, memberId:other, baseline:[],
      lines:[{productId:s.productId,quantity:2}]});
    expect(result).toMatchObject({newBalance:-12});
    const [row] = await sql`SELECT sum(amount)::float8 AS balance FROM ledger_entries WHERE member_id=${other}`;
    expect(row.balance).toBe(-12);
    await s.amountsMatch();
  });

  it.each(["debt", "both"])("keeps the holder card refundable after transfer (%s)", async mode => {
    const s = await closedOrder("transfer_" + mode, 0, "per_order");
    await sql`UPDATE order_cycles SET settled_at=now() WHERE cycle_id=${s.cycleId}`;
    const line = scope.id(mode + "_holder_line");
    await sql`INSERT INTO orders(order_line_id,cycle_id,member_id,product_id,quantity,unit_price_snapshot,line_total,updated_at)
      VALUES (${line},${s.cycleId},${s.holder},${s.productId},2,5,10,now())`;
    await scope.addLedger(mode + "_holdercharge", s.holder, "order_charge", -10, s.cycleId);
    const paid = await scope.createPaidOrderPayment(mode + "_holderpay", s.cycleId, 1000, s.holder);
    if (mode === "both") await scope.createPaidOrderPayment("secondpay", s.cycleId, 1000, s.person);
    await s.join(mode === "both" ? 0 : -1000);
    if (mode === "debt") {
      const id = scope.id("paybalance");
      await sql`INSERT INTO payments(payment_id,member_id,provider,status,amount_cents,currency,refunded_cents,created_at,updated_at,kind)
        VALUES (${id},${s.holder},'stripe','pending',1000,'eur',0,now(),now(),'balance')`;
      await applyBalanceCredit({kind:"balance_credit",paymentId:id,sessionId:"cs_bal",amountCents:1000,currency:"eur",paymentIntentId:scope.id("pi")});
      const preview = await previewSettlement(getDb(), s.cycleId);
      expect(preview.members.some(m => m.plan.kind === "due")).toBe(false);
    }
    await adminUpdateOrderLineActuals({orderLineId:line,actualQuantity:null,actualLineTotal:"7"});
    const preview = await previewSettlement(getDb(), s.cycleId);
    expect(preview.members.find(m => m.memberId === s.holder && m.payer === s.holder)?.plan).toMatchObject({
      kind:"refund", refunds:[{paymentId:paid.paymentId,amountCents:300}],
    });
  });

  it("keeps a late payment and its automatic return on the same account", async () => {
    await scope.createMember();
    const {cycleId,productIds} = await scope.createCycle("late", {paymentMode:"per_order",products:[{name:"Rice",unitPrice:5}]});
    const p = await scope.createPendingOrderPayment("late",cycleId,1000,[{productId:productIds[0],quantity:2,unitPriceCents:500}]);
    await sql`UPDATE payments SET status='expired' WHERE payment_id=${p.paymentId}`;
    const holder = await scope.createExtraMember("lateholder");
    const inviteId = scope.id("lateinvite");
    await sql`INSERT INTO family_invites(invite_id,account_id,member_id,invited_by,created_at,expires_at)
      VALUES(${inviteId},${holder},${scope.memberId},'test',now(),now()+interval '1 day')`;
    await mergeMembers(getDb(),{survivorId:holder, absorbedId:scope.memberId, actingMemberId:scope.memberId,
      adminEmail:"int-test@example.invalid",mode:"link", inviteId});
    await sql`UPDATE members SET household_of=NULL WHERE member_id=${scope.memberId}`;
    await sql`UPDATE order_cycles SET status='closed',closed_at=now() WHERE cycle_id=${cycleId}`;
    const stripe = { refunds: { create: async (r: {amount:number;payment_intent:string;metadata:{refundId:string}}) =>
      ({...r,id:"re_"+r.metadata.refundId,status:"succeeded",created:1}) } };
    await applyOrderCredit({kind:"order_credit",paymentId:p.paymentId,cycleId,sessionId:p.sessionId,amountCents:1000,
      currency:"eur",paymentIntentId:p.paymentIntentId},stripe as never);
    const rows = await sql`SELECT member_id,sum(amount)::float8 AS balance,count(*)::int AS n FROM ledger_entries
      WHERE payment_id=${p.paymentId} GROUP BY member_id`;
    expect(rows).toEqual([{member_id:holder,balance:0,n:2}]);
  });

  it("reports only committed sheet changes and the amount on a partial error", async () => {
    const s = await closedOrder("partial");
    const second = scope.id("second_product");
    await sql`INSERT INTO products(product_id,cycle_id,name,unit_price,sort_order,active)
      VALUES (${second},${s.cycleId},'Salt',5,2,true)`;
    await sql`INSERT INTO orders(order_line_id,cycle_id,member_id,product_id,quantity,unit_price_snapshot,line_total,updated_at)
      VALUES (${scope.id("second_line")},${s.cycleId},${s.person},${second},2,5,10,now())`;
    await scope.addLedger("extraLine", s.person, "correction", -10, s.cycleId);
    await s.join(-2000);
    const book = new ExcelJS.Workbook();
    await book.xlsx.load((await buildSupplierDistinta(s.cycleId)).content as never);
    let col = 0;
    const rows: number[] = [];
    book.getWorksheet("_meta")!.eachRow(r => {
      if (r.getCell(1).value === "product") rows.push(Number(r.getCell(2).value));
      if (r.getCell(4).value === s.person) col = Number(r.getCell(3).value);
    });
    for (const row of rows) book.getWorksheet("Distinta")!.getCell(row, col).value = 7;
    const fileBase64 = Buffer.from(await book.xlsx.writeBuffer()).toString("base64");
    const apply = () => adminApplyDistintaImport({cycleId:s.cycleId,fileBase64,fileName:"test.xlsx"});
    const trigger = scope.id("fail_second");
    await rawClient().query(`CREATE FUNCTION ${trigger}() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF NEW.cycle_id = '${s.cycleId}' AND EXISTS
        (SELECT 1 FROM orders WHERE cycle_id = NEW.cycle_id AND actual_line_total IS NOT NULL)
        THEN RAISE EXCEPTION 'synthetic failure'; END IF; RETURN NEW; END $$`);
    try {
      await rawClient().query(`CREATE TRIGGER ${trigger} BEFORE UPDATE ON orders FOR EACH ROW EXECUTE FUNCTION ${trigger}()`);
      expect(await apply()).toHaveProperty("error");
    } finally {
      await rawClient().query(`DROP FUNCTION ${trigger}() CASCADE`);
    }
    await s.balances(-17);
    const [notice] = await sql`SELECT body FROM notifications WHERE member_id=${s.holder}`;
    expect(notice.body).toMatch(/3[.,]00/);
    await apply();
    await s.balances(-14, 2);
    await s.amountsMatch();
  });

  it("undoes a pre-upgrade delivery credited on an already merged member", async () => {
    const s = await closedOrder("old_delivery");
    await mergeMembers(getDb(), { survivorId:s.holder,absorbedId:s.person,actingMemberId:null,adminEmail:"int-test@example.invalid" });
    const [line] = await sql`UPDATE orders SET actual_quantity=0,actual_line_total=0
      WHERE order_line_id=${s.orderLineId} RETURNING xmin::text AS revision`;
    await scope.addLedger("old_delivery_credit",s.person,"correction",10,s.cycleId);
    const id = scope.id("old_audit");
    const payload = {lineRevision:line.revision, members:[{memberId:s.person,deltaCents:1000}],
      changes:[{orderLineId:s.orderLineId,before:{actualQuantity:null,actualTotalCents:null},after:{actualQuantity:0,actualTotalCents:0}}]};
    await sql`INSERT INTO audit_log(audit_id,user_email,action,entity_type,entity_id,payload_json,created_at)
      VALUES(${id},'test','cycle_delivery_adjusted','cycle',${s.cycleId},${JSON.stringify(payload)},now())`;
    const undo = await previewCycleDeliveryUndo(s.cycleId,id);
    if (!undo.ok) throw new Error(undo.error);
    expect(await undoCycleDelivery(s.cycleId,id,undo.preview.snapshot)).toMatchObject({ok:true});
    await s.check(-10,0);
    await s.amountsMatch();
  });

  it("settles a transferred shortfall once on the holder", async () => {
    const s = await closedOrder("short", 0, "per_order");
    await sql`UPDATE order_cycles SET settled_at=now() WHERE cycle_id=${s.cycleId}`;
    await scope.createPaidOrderPayment("paidshort", s.cycleId, 990, s.person);
    await s.join(-10);
    const settle = () => settleCycle(getDb(), s.cycleId, { by: "int-test@example.invalid", stripe: null, carryShortfall: false });
    await settle();
    await settle();
    await s.balances(0, 0);
  });

  it.each([31, 74, 185, 302, 563, 798])("conserves money through family transitions, seed %i", async seed => {
    let state = seed;
    const random = (n: number) => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) % n);
    const name = "seed" + seed;
    const card = seed % 2 === 1;
    const s = await closedOrder(name, 0, card ? "per_order" : "wallet");
    const second = await scope.createExtraMember(name + "_second");
    let expected = -10;
    const check = async () => {
      const [[row], broken, refunds] = await Promise.all([sql`SELECT sum(l.amount)::float8 AS total,
        coalesce(sum(abs(debt)) FILTER (WHERE linked),0)::float8 AS hidden FROM (
          SELECT m.member_id,sum(amount) AS amount,sum(amount) AS debt,
            (household_of IS NOT NULL OR merged_into IS NOT NULL) AS linked
          FROM members m JOIN ledger_entries e USING(member_id)
          WHERE m.member_id IN (${s.person},${s.holder},${second}) GROUP BY m.member_id
        ) l`,
      sql`SELECT r.entry_id FROM ledger_entries r LEFT JOIN ledger_entries o ON o.entry_id=r.reverses
        WHERE r.cycle_id=${s.cycleId} AND r.type='reversal' AND
        (o.reversed_by IS DISTINCT FROM r.entry_id OR r.member_id<>o.member_id OR r.amount<>-o.amount)`,
      sql`SELECT r.refund_id FROM refunds r JOIN payments p USING(payment_id)
        WHERE r.cycle_id=${s.cycleId} AND (p.member_id<>r.member_id OR p.member_id<>${s.person})`,
      card ? null : s.amountsMatch()]);
      expect(row).toEqual({ total: expected, hidden: 0 });
      expect(broken).toEqual([]);
      expect(refunds).toEqual([]);
    };
    await check();
    if (card) {
      await scope.createPaidOrderPayment(name + 'card', s.cycleId, 1000, s.person);
      await sql`UPDATE order_cycles SET settled_at=now() WHERE cycle_id=${s.cycleId}`;
      expected = 0;
      await check();
    }
    await s.join(expected * 100);
    await check();
    await s.leave();
    await check();
    if (card) await s.join(0, second);
    else {
      const merged = await mergeMembers(getDb(), { survivorId: second, absorbedId: s.person,
        actingMemberId: null, adminEmail: "int-test@example.invalid" });
      expect(merged.decision.ok).toBe(true);
    }
    await check();
    let price = 10, shipping = 0;
    for (let i = 0; i < 6; i++) {
      if (card || random(3)) {
        const next = 1 + random(8);
        await adminUpdateOrderLineActuals({ orderLineId: s.orderLineId, actualQuantity: null, actualLineTotal: String(next) });
        expected += price - next;
        price = next;
      } else {
        const next = 1 + random(5);
        await adminUpdateCycle(s.cycleId, { shippingMode: "fixed_per_member", shippingCostPerMember: String(next) });
        expected += shipping - next;
        shipping = next;
      }
      await check();
    }
    if (card) {
      const sent: number[] = [];
      const stripe = { refunds: { create: async (p: { amount: number; payment_intent: string; metadata: { refundId: string } }) => {
        sent.push(p.amount);
        return { ...p, id: "re_" + p.metadata.refundId, status: "succeeded", created: 1 };
      } } };
      for (let i = 0; i < 2; i++) {
        await settleCycle(getDb(), s.cycleId, { by: "int-test", stripe: stripe as never });
        expect(sent).toEqual([(10 - price) * 100]);
        expected = 0;
        await check();
      }
    } else {
      const [e] = await sql`SELECT entry_id,amount FROM ledger_entries WHERE cycle_id=${s.cycleId}
        AND type='correction' AND NOT routing_only ORDER BY created_at DESC LIMIT 1`;
      if (e) {
        expect(await adminDeleteLedgerEntry(e.entry_id)).toEqual({});
        expected -= Number(e.amount);
        await check();
      }
      for (let i = 0; i < 2; i++) {
        await adminCancelClosedCycle(s.cycleId, { refundShipping: true, reason: name });
        expected = 0;
        await check();
      }
    }
  });

  it("cancels the same transferred order only once across simultaneous requests", async () => {
    const s = await closedOrder("cancel_parallel");
    await s.join();
    const cancel = () => adminCancelClosedCycle(s.cycleId, { refundShipping: true, reason: "test" });
    const results = await Promise.all([cancel(), cancel()]);
    expect(results.filter(result => "refundedMembers" in result)).toHaveLength(1);
    expect(results.filter(result => "error" in result)).toHaveLength(1);
    await s.check(0, 1);
  });

  it.each(["join", "credit"])("serializes the family handoff and credit with %s first", async first => {
    const s = await closedOrder("join_credit_" + first, 0, "per_order");
    await sql`UPDATE order_cycles SET settled_at = now() WHERE cycle_id = ${s.cycleId}`;
    // A pending payment blocks joining. An expired session can still be paid late.
    const id = scope.id("concurrent_balance_" + first);
    await sql`INSERT INTO payments(payment_id,member_id,provider,status,amount_cents,currency,refunded_cents,created_at,updated_at,kind)
      VALUES (${id},${s.person},'stripe','expired',1000,'eur',0,now(),now(),'balance')`;
    const action = { kind: "balance_credit" as const, paymentId: id, sessionId: scope.id("cs_concurrent_" + first),
      amountCents: 1000, currency: "eur", paymentIntentId: scope.id("pi_concurrent_" + first) };
    const inviteId = scope.id("concurrent_invite_" + first);
    await sql`INSERT INTO family_invites (invite_id, account_id, member_id, invited_by, created_at, expires_at)
      VALUES (${inviteId}, ${s.holder}, ${s.person}, 'int-test@example.invalid', now(), now() + interval '7 days')`;
    const lock = await holdMemberLock(s.person, s.person);
    const join = () => mergeMembers(getDb(), {
      survivorId: s.holder, absorbedId: s.person, actingMemberId: s.person,
      adminEmail: "int-test@example.invalid", mode: "link", inviteId,
    });
    const credit = () => applyBalanceCredit(action);
    const operations = first === "join" ? [join, credit] : [credit, join];
    const attempts: Promise<PromiseSettledResult<unknown>[]>[] = [];
    try {
      for (const operation of operations) {
        attempts.push(Promise.allSettled([operation()]));
        await lock.waitForWaiters(attempts.length);
      }
    } finally {
      try { await lock.release(); } finally { await Promise.all(attempts); }
    }
    const [winner, loser] = (await Promise.all(attempts)).flat();
    expect(winner.status).toBe("fulfilled");
    expect(loser.status).toBe("rejected");
    if (first === "credit") {
      expect((await join()).decision.ok).toBe(true);
      await credit();
      expect(await sql`SELECT member_id, amount::text FROM ledger_entries WHERE payment_id=${id}`)
        .toEqual([{ member_id: s.person, amount: "10.00" }]);
      expect(await sql`SELECT audit_id FROM audit_log WHERE entity_id=${id} AND action='stripe_balance_payment'`).toHaveLength(1);
      await s.balances(0, 0);
      return;
    }
    expect(loser.status === "rejected" && loser.reason.message).toMatch(/22012|division by zero/);
    expect(await sql`SELECT status FROM payments WHERE payment_id=${id}`).toEqual([{ status: "expired" }]);
    expect(await sql`SELECT entry_id FROM ledger_entries WHERE payment_id=${id}`).toHaveLength(0);
    await applyBalanceCredit(action);
    await applyBalanceCredit(action);
    expect(await sql`SELECT member_id, order_source, amount::text FROM ledger_entries WHERE payment_id=${id}`)
      .toEqual([{ member_id: s.holder, order_source: s.person, amount: "10.00" }]);
    expect(await sql`SELECT audit_id FROM audit_log WHERE entity_id=${id} AND action='stripe_balance_payment'`).toHaveLength(1);
    await s.balances(0);
  });

  it("keeps a single payer's card for the transferred settlement", async () => {
    const s = await closedOrder("over", 0, "per_order");
    await sql`UPDATE order_cycles SET settled_at=now() WHERE cycle_id=${s.cycleId}`;
    const payment = await scope.createPaidOrderPayment("paidover", s.cycleId, 1100, s.person);
    await s.join(100);
    const preview = await previewSettlement(getDb(), s.cycleId);
    expect(preview.members).toMatchObject([{ memberId: s.holder, plan: { kind: "refund",
      refunds: [{ paymentId: payment.paymentId, amountCents: 100 }] } }]);
  });

  it("keeps separate credits for different family cards", async () => {
    const s = await closedOrder("pooled", 0, "per_order");
    await sql`UPDATE order_cycles SET settled_at=now() WHERE cycle_id=${s.cycleId}`;
    await scope.createPaidOrderPayment("first_card", s.cycleId, 1000, s.person);
    const own = await scope.createPaidOrderPayment("other_card", s.cycleId, 100, s.holder);
    await s.join(0);
    const preview = await previewSettlement(getDb(), s.cycleId);
    expect(preview.members.find(m => m.payer === s.holder)).toMatchObject({ memberId: s.holder, plan: { kind: "refund",
      refunds: [{ paymentId: own.paymentId, amountCents: 100 }], excessCents: 0 } });
  });

  it("routes a mixed payment refund outside the cycle to the same holder", async () => {
    const s = await closedOrder("mixed", 0, "per_order");
    await sql`UPDATE order_cycles SET settled_at=now() WHERE cycle_id=${s.cycleId}`;
    const payment = await scope.createPaidOrderPayment("mixedPay", s.cycleId, 1000, s.person);
    await sql`UPDATE payments SET balance_cents = 100 WHERE payment_id = ${payment.paymentId}`;
    await s.join(0);
    await s.leave();
    await upsertStripeRefund({ stripeRefundId: scope.id("mixedRefund"), paymentIntentId: payment.paymentIntentId,
      amountCents: 1000, currency: "eur", status: "pending", appRefundId: null, createdAt: 1 });
    await s.balances(-10);
  });

  it("waits for the family handoff before booking a concurrent refund", async () => {
    const s = await closedOrder("race", 0, "per_order");
    await sql`UPDATE order_cycles SET settled_at=now() WHERE cycle_id=${s.cycleId}`;
    const payment = await scope.createPaidOrderPayment("raceCard", s.cycleId, 1000, s.person);
    // Reproduce the zero-balance join while its row locks are still held.
    const join = rawClient().transaction(tx => [
      tx`SELECT 1 FROM members WHERE member_id IN (${s.holder}, ${s.person}) ORDER BY member_id FOR UPDATE`,
      tx`UPDATE members SET household_of=${s.holder}, updated_at=now() WHERE member_id=${s.person}`,
      tx`SELECT pg_sleep(2)`,
    ]);
    const joining = Promise.resolve(join);
    try {
      for (let i = 0; i < 20; i++) {
        const free = await sql`SELECT 1 FROM members WHERE member_id=${s.person} FOR UPDATE SKIP LOCKED`;
        if (!free.length) break;
        if (i === 19) throw new Error("Join did not hold the member lock");
        await new Promise(resolve => setTimeout(resolve, 20));
      }
      await upsertStripeRefund({ stripeRefundId: scope.id("concurrent"), paymentIntentId: payment.paymentIntentId,
        amountCents: 500, currency: "eur", status: "pending", appRefundId: null, createdAt: 1 });
    } finally {
      await joining;
    }
    await s.balances(-5);
  });

  it("keeps the original card payment but routes late refund and reversal to its holder", async () => {
    const s = await closedOrder("card", 0, "per_order");
    await sql`UPDATE order_cycles SET settled_at=now() WHERE cycle_id=${s.cycleId}`;
    const payment = await scope.createPaidOrderPayment("settled", s.cycleId, 1000, s.person);
    await s.join(0);
    await s.leave();
    const event = { stripeRefundId: scope.id("refund"), paymentIntentId: payment.paymentIntentId,
      amountCents: 500, currency: "eur", status: "pending", appRefundId: null, createdAt: 1 };
    await upsertStripeRefund(event);
    await upsertStripeRefund(event);
    await s.balances(-5);
    await upsertStripeRefund({ ...event, status: "failed" });
    await s.balances(0, 2);
    const [paymentRow] = await sql`SELECT member_id FROM payments WHERE payment_id = ${payment.paymentId}`;
    expect(paymentRow.member_id).toBe(s.person);
  });

  it("adjusts and undoes delivery on the survivor after an account merge", async () => {
    const s = await closedOrder("deliverymerge");
    const result = await mergeMembers(getDb(), { survivorId: s.holder, absorbedId: s.person,
      actingMemberId: null, adminEmail: "int-test@example.invalid" });
    expect(result.decision.ok).toBe(true);
    await s.balances(-10, 0);
    const changes = [{ orderLineId: s.orderLineId, actualQuantity: 0, actualTotalCents: 0 }];
    const preview = await previewCycleDelivery(s.cycleId, changes);
    if (!preview.ok) throw new Error(preview.error);
    const applied = await applyCycleDelivery(s.cycleId, changes, preview.preview.snapshot);
    if (!applied.ok) throw new Error(applied.error);
    expect(await applyCycleDelivery(s.cycleId, changes, preview.preview.snapshot)).toEqual(applied);
    await s.balances(0);
    const undo = await previewCycleDeliveryUndo(s.cycleId, applied.adjustmentId);
    if (!undo.ok) throw new Error(undo.error);
    expect(await undoCycleDelivery(s.cycleId, applied.adjustmentId, undo.preview.snapshot)).toMatchObject({ ok: true });
    await s.balances(-10, 2);
  });

  it("undo uses the credited holder after a change of family", async () => {
    const s = await closedOrder("switch");
    await s.join();
    const changes = [{ orderLineId: s.orderLineId, actualQuantity: 0, actualTotalCents: 0 }];
    const preview = await previewCycleDelivery(s.cycleId, changes);
    if (!preview.ok) throw new Error(preview.error);
    const result = await applyCycleDelivery(s.cycleId, changes, preview.preview.snapshot);
    if (!result.ok) throw new Error(result.error);
    await s.leave();
    await s.join(0, await scope.createExtraMember("next"));
    const undo = await previewCycleDeliveryUndo(s.cycleId, result.adjustmentId);
    if (!undo.ok) throw new Error(undo.error);
    expect(await undoCycleDelivery(s.cycleId, result.adjustmentId, undo.preview.snapshot)).toMatchObject({ ok: true });
    await s.balances(-10, 2);
  });

  it("credits the holder, then debits the holder on undo, notifying the family both times", async () => {
    const { cycleId, orderLineId, join, check } = await closedOrder("delivery");
    const changes = [{ orderLineId, actualQuantity: 0, actualTotalCents: 0 }];
    await join();
    await check(-10, 0);
    const preview = await previewCycleDelivery(cycleId, changes);
    if (!preview.ok) throw new Error(preview.error);
    const applied = await applyCycleDelivery(cycleId, changes, preview.preview.snapshot);
    if (!applied.ok) throw new Error(applied.error);
    await check(0, 1);
    const undo = await previewCycleDeliveryUndo(cycleId, applied.adjustmentId);
    if (!undo.ok) throw new Error(undo.error);
    expect(await undoCycleDelivery(cycleId, applied.adjustmentId, undo.preview.snapshot)).toMatchObject({ ok: true });
    await check(-10, 2);
  });

  it("edits the original lines but reports the holder's new balance and notifies the family", async () => {
    const { cycleId, person, productId, join, check } = await closedOrder("edit");
    await join();
    const result = await adminEditClosedOrder({
      cycleId, memberId: person, baseline: [{ productId, quantity: 2 }], lines: [{ productId, quantity: 1 }],
    });
    await check(-5, 1);
    expect(result).toMatchObject({ newBalance: -5, delta: -5 });
  });

  it("sends one combined notice when two original orders now share a balance", async () => {
    const { cycleId, person, holder, productId, orderLineId, join } = await closedOrder("both");
    const holderLine = scope.id("holder_line");
    await sql`INSERT INTO orders (order_line_id, cycle_id, member_id, product_id, quantity, unit_price_snapshot, line_total, updated_at)
      VALUES (${holderLine}, ${cycleId}, ${holder}, ${productId}, 1, 5, 5, now())`;
    await scope.addLedger("both_holder", holder, "order_charge", -5, cycleId);
    await scope.addLedger("both_fee", person, "shipping_charge", -2, cycleId);
    await join(-1200);
    const changes = [orderLineId, holderLine].map((id) => ({ orderLineId: id, actualQuantity: 0, actualTotalCents: 0 }));
    const preview = await previewCycleDelivery(cycleId, changes);
    if (!preview.ok) throw new Error(preview.error);
    expect(preview.preview.members).toMatchObject([{ memberId: holder, nextTotalCents: 200, deltaCents: 1500 }]);
    expect(await applyCycleDelivery(cycleId, changes, preview.preview.snapshot)).toMatchObject({ ok: true });
    const notices = await sql`SELECT member_id FROM notifications WHERE cycle_id = ${cycleId}`;
    expect(notices.map((row) => row.member_id).sort()).toEqual([person, holder].sort());
  });

  it("rejects a delivery preview prepared before the family joined", async () => {
    const { cycleId, orderLineId, join, check } = await closedOrder("stale");
    const changes = [{ orderLineId, actualQuantity: 0, actualTotalCents: 0 }];
    const preview = await previewCycleDelivery(cycleId, changes);
    if (!preview.ok) throw new Error(preview.error);
    await join();
    expect(await applyCycleDelivery(cycleId, changes, preview.preview.snapshot)).toEqual({ ok: false, error: "stale" });
    await check(-10, 0);
  });
});
