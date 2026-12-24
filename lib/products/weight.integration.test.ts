import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { adminLoadFromCatalog, adminUpdateCycleProduct, adminUpsertCatalogProduct } from "@/lib/actions/admin";
import { describeDb, makeScope } from "@/test/int/fixtures";

const manager = { access: "admin", email: "int-test@example.invalid", memberId: "x" };
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({
  requireAdmin: async () => manager,
  requireOrderManager: async () => manager,
}));

describeDb("a product paid by weight, from the catalogue to the cycle", () => {
  const scope = makeScope("byweight");
  const { sql } = scope;
  const supplierId = scope.id("supplier");
  const name = scope.id("Zucca");
  let cycleId: string;

  const catalogue = async () =>
    (await sql`SELECT catalog_product_id AS id, unit_price, expected_weight_kg AS kg FROM supplier_products WHERE supplier_id = ${supplierId} AND active`)[0];
  const inCycle = async () => (await sql`SELECT product_id AS id, expected_weight_kg AS kg FROM products WHERE cycle_id = ${cycleId}`)[0];

  beforeAll(async () => {
    await scope.createMember();
    cycleId = (await scope.createCycle("veg", { products: [] })).cycleId;
    await sql`INSERT INTO suppliers (supplier_id, name, active, created_at) VALUES (${supplierId}, ${supplierId}, true, now())`;
  });
  afterAll(async () => {
    const ids = (await sql`SELECT catalog_product_id AS id FROM supplier_products WHERE supplier_id = ${supplierId}`).map((r) => r.id);
    await sql`DELETE FROM audit_log WHERE entity_id = ANY(${[...ids, cycleId]})`;
    await sql`DELETE FROM products WHERE cycle_id = ${cycleId}`;
    await sql`DELETE FROM supplier_products WHERE supplier_id = ${supplierId}`;
    await sql`DELETE FROM suppliers WHERE supplier_id = ${supplierId}`;
    await scope.cleanup();
  });

  it("keeps the weight across a price change, and drops it when the switch goes off", async () => {
    const product = { supplierId, name, format: "1 pezzo", unitPrice: 12, pricePerKg: 8 };
    expect(await adminUpsertCatalogProduct({ ...product, expectedWeightKg: "abc" })).toHaveProperty("error");
    expect(await adminUpsertCatalogProduct({ ...product, expectedWeightKg: "1,5" })).toEqual({});
    const { id } = await catalogue();
    expect(await adminUpsertCatalogProduct({ ...product, catalogProductId: id, unitPrice: 13, expectedWeightKg: "1,5" })).toEqual({ archived: true });
    const repriced = await catalogue();
    expect(repriced).toMatchObject({ unit_price: "13.00", kg: "1.500" });
    // A caller that does not know the field leaves it alone.
    await adminUpsertCatalogProduct({ ...product, catalogProductId: repriced.id, unitPrice: 14 });
    expect(await catalogue()).toMatchObject({ unit_price: "14.00", kg: "1.500" });
  });

  it("copies the weight into the cycle, where it can change on its own", async () => {
    await adminLoadFromCatalog(cycleId, [(await catalogue()).id]);
    const product = await inCycle();
    expect(product.kg).toBe("1.500");
    const edit = { name, format: "1 pezzo", unitPrice: 14 };
    expect(await adminUpdateCycleProduct(product.id, { ...edit, expectedWeightKg: "1.8" })).toEqual({});
    expect((await inCycle()).kg).toBe("1.800");
    expect((await catalogue()).kg).toBe("1.500");
    expect(await adminUpdateCycleProduct(product.id, { ...edit, expectedWeightKg: "0" })).toHaveProperty("error");
    expect(await adminUpdateCycleProduct(product.id, { ...edit, expectedWeightKg: "" })).toEqual({});
    expect((await inCycle()).kg).toBeNull();
  });
});
