import ExcelJS from "exceljs";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import {
  adminBuildSupplierDistinta,
  adminGetSupplierEmailDefaults,
  adminPreviewDistintaImport,
  adminSendSupplierEmail,
  adminUpsertSupplier,
} from "@/lib/actions/admin";
import { describeDb, makeScope } from "@/test/int/fixtures";

const manager = { access: "admin", email: "int-test@example.invalid", memberId: "x" };
const mail = vi.hoisted(() => ({ sent: [] as { text: string; attachments: { filename: string; content: Buffer }[] }[] }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({
  requireAdmin: async () => manager,
  requireOrderManager: async () => manager,
}));
vi.mock("@/lib/email/resend", () => ({
  getMailFromDefault: () => "gas@example.invalid",
  sendMail: async (m: (typeof mail.sent)[number]) => {
    mail.sent.push(m);
    return { id: "mail_1" };
  },
}));

// Everything a workbook holds, hidden sheets, notes and properties included.
async function everythingIn(content: Buffer): Promise<string> {
  const wb = new ExcelJS.Workbook();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await wb.xlsx.load(content as any);
  const parts: string[] = [JSON.stringify(wb.model)];
  wb.eachSheet((ws) => ws.eachRow((row) => row.eachCell((cell) => parts.push(String(cell.value), JSON.stringify(cell.note ?? "")))));
  return parts.join("\n");
}

describeDb("the order a supplier receives", () => {
  const scope = makeScope("ordertotals");
  const { sql } = scope;
  const supplierId = scope.id("supplier");
  let cycleId: string;
  let other: string;
  let people: string[];

  beforeAll(async () => {
    await scope.createMember();
    other = await scope.createExtraMember("other");
    const cycle = await scope.createCycle("veg", {
      products: [
        { name: "Zucca", unitPrice: 2.4 },
        { name: "Aglio", unitPrice: 1.1 },
      ],
    });
    cycleId = cycle.cycleId;
    const [zucca, aglio] = cycle.productIds;
    const line = (id: string, member: string, product: string, qty: number, price: number) =>
      sql`INSERT INTO orders (order_line_id, cycle_id, member_id, product_id, quantity, unit_price_snapshot, line_total, updated_at)
        VALUES (${scope.id(id)}, ${cycleId}, ${member}, ${product}, ${qty}, ${price}, ${(qty * price).toFixed(2)}, now())`;
    await line("l1", scope.memberId, zucca, 2, 2.4);
    await line("l2", other, zucca, 3, 2.4);
    await line("l3", other, aglio, 1, 1.1);
    await sql`INSERT INTO suppliers (supplier_id, name, email, active, created_at) VALUES (${supplierId}, 'Fornitore di prova', 'fornitore@example.invalid', true, now())`;
    await sql`UPDATE order_cycles SET supplier_id = ${supplierId}, status = 'closed', closed_at = now() WHERE cycle_id = ${cycleId}`;
    // Names of their own: the fixtures name members and cycles alike.
    await sql`UPDATE members SET full_name = 'Ortensia Provasocia' WHERE member_id = ${scope.memberId}`;
    await sql`UPDATE members SET full_name = 'Gualtiero Provasocio' WHERE member_id = ${other}`;
    const rows = await sql`SELECT member_id, full_name, email FROM members WHERE member_id IN (${scope.memberId}, ${other})`;
    people = rows.flatMap((r) => [r.member_id, r.full_name, r.email] as string[]);
  });
  beforeEach(() => {
    mail.sent.length = 0;
  });
  afterAll(async () => {
    await sql`UPDATE order_cycles SET supplier_id = NULL WHERE supplier_id = ${supplierId}`;
    await sql`DELETE FROM suppliers WHERE supplier_id = ${supplierId} OR name LIKE ${scope.id("new") + "%"}`;
    await sql`DELETE FROM audit_log WHERE entity_id = ${cycleId}`;
    await scope.cleanup();
  });

  it("keeps the sheet by member for a supplier who was already there", async () => {
    const defaults = await adminGetSupplierEmailDefaults(cycleId);
    expect(defaults).toMatchObject({ ok: true, orderSheet: "members" });
    expect(await adminSendSupplierEmail(cycleId, {})).toMatchObject({ ok: true });
    const text = await everythingIn(mail.sent[0].attachments[0].content);
    expect(text).toContain(people[1]);
    expect(text).toContain("_meta");
  });

  it("puts no member in the totals file, in its hidden parts, in the email or in the copied text", async () => {
    const defaults = await adminGetSupplierEmailDefaults(cycleId);
    if ("error" in defaults) throw new Error(defaults.error);
    expect(await adminSendSupplierEmail(cycleId, { orderSheet: "totals" })).toMatchObject({ ok: true, rowCount: 2 });
    const [sent] = mail.sent;
    const file = await everythingIn(sent.attachments[0].content);
    for (const person of people) {
      expect(file).not.toContain(person);
      expect(sent.text).not.toContain(person);
      expect(defaults.orderText).not.toContain(person);
    }
    expect(file).not.toContain("_meta");
    expect(sent.text).toContain("5 × Zucca");
    expect(defaults.orderText).toContain("1 × Aglio");
  });

  it("writes first names only, in every part of the file, and still reads it back", async () => {
    await sql`UPDATE members SET full_name = 'Ortensia Altrasocia' WHERE member_id = ${other}`;
    try {
      const built = await adminBuildSupplierDistinta(cycleId, "names");
      if ("error" in built) throw new Error(built.error);
      const content = Buffer.from(built.base64, "base64");
      const file = await everythingIn(content);
      expect(file).not.toMatch(/Provasocia|Altrasocia|@/);
      const defaults = await adminGetSupplierEmailDefaults(cycleId);
      if ("error" in defaults) throw new Error(defaults.error);
      expect(defaults.numberedNames.map((p) => p.fullName).sort()).toEqual(["Ortensia Altrasocia", "Ortensia Provasocia"]);
      for (const { label } of defaults.numberedNames) expect(file).toContain(label);

      const label = defaults.numberedNames.find((p) => p.fullName === "Ortensia Altrasocia")!.label;
      const wb = new ExcelJS.Workbook();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await wb.xlsx.load(content as any);
      const ws = wb.worksheets[0];
      let column = 0;
      ws.getRow(4).eachCell((cell, c) => { if (cell.value === label) column = c; });
      ws.getCell(5, column).value = 1.5; // Aglio
      const expected = { memberName: "Ortensia Altrasocia", productName: "Aglio", newTotal: 1.5 };
      const xlsx = Buffer.from(await wb.xlsx.writeBuffer()).toString("base64");
      const r = await adminPreviewDistintaImport({ cycleId, fileBase64: xlsx, fileName: "ordine.xlsx" });
      expect(r).toMatchObject({ ok: true, preview: { errors: [], corrections: [expected] } });

      // Saved as CSV the hidden sheet is lost: the labels alone find the person.
      const rows: string[] = [];
      ws.eachRow({ includeEmpty: true }, (row) => {
        rows.push(Array.from({ length: ws.columnCount }, (_, c) => {
          const v = row.getCell(c + 1).value;
          return v && typeof v === "object" ? "" : String(v ?? "");
        }).join(";"));
      });
      const csv = await adminPreviewDistintaImport({ cycleId, fileBase64: Buffer.from(rows.join("\n")).toString("base64"), fileName: "ordine.csv" });
      expect(csv).toMatchObject({ ok: true, preview: { errors: [], corrections: [expected] } });
    } finally {
      await sql`UPDATE members SET full_name = 'Gualtiero Provasocio' WHERE member_id = ${other}`;
    }
  });

  it("sums the members' lines per product, alphabetically, with the order's total", async () => {
    const built = await adminBuildSupplierDistinta(cycleId, "totals");
    if ("error" in built) throw new Error(built.error);
    const wb = new ExcelJS.Workbook();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await wb.xlsx.load(Buffer.from(built.base64, "base64") as any);
    expect(wb.worksheets).toHaveLength(1);
    const ws = wb.worksheets[0];
    const cells = (r: number) => [1, 4, 5, 6].map((c) => ws.getCell(r, c).value);
    expect(cells(4)).toEqual(["Aglio", 1, 1.1, 1.1]);
    expect(cells(5)).toEqual(["Zucca", 5, 2.4, 12]);
    expect(ws.getCell(6, 6).result).toBe(13.1);
  });

  it("refuses the totals file on upload, without touching anything", async () => {
    const built = await adminBuildSupplierDistinta(cycleId, "totals");
    if ("error" in built) throw new Error(built.error);
    const r = await adminPreviewDistintaImport({ cycleId, fileBase64: built.base64, fileName: "ordine.xlsx" });
    if ("error" in r) throw new Error(r.error);
    expect(r.preview.errors).not.toEqual([]);
    expect(r.preview.corrections).toEqual([]);
  });

  it("starts a new supplier on totals, and an edit without the choice leaves it alone", async () => {
    const name = scope.id("new");
    expect(await adminUpsertSupplier({ name })).toEqual({});
    const read = async () => (await sql`SELECT supplier_id, order_sheet FROM suppliers WHERE name = ${name}`)[0];
    const created = await read();
    expect(created.order_sheet).toBe("totals");
    await adminUpsertSupplier({ supplierId: created.supplier_id, name, orderSheet: "members" });
    expect((await read()).order_sheet).toBe("members");
    await adminUpsertSupplier({ supplierId: created.supplier_id, name, orderSheet: "totals" });
    await adminUpsertSupplier({ supplierId: created.supplier_id, name });
    expect((await read()).order_sheet).toBe("totals");
  });
});
