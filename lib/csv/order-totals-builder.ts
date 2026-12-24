import { eq, sql } from "drizzle-orm";
import ExcelJS from "exceljs";
import { t } from "@/lib/i18n";
import { brand } from "@/lib/brand";
import { getDb } from "@/lib/db/client";
import { orderCycles, orders, products, suppliers } from "@/lib/db/schema";
import type { OrderTotal } from "@/lib/suppliers/order-sheet";
import { FILL_HEADER, FILL_TOTAL, slug } from "./distinta-builder";

/**
 * What a cycle ordered, per product, as ordered (not as weighed). The query
 * never reads who ordered: the file and the email built on it cannot leak it.
 */
export async function readOrderTotals(cycleId: string): Promise<OrderTotal[]> {
  const rows = await getDb()
    .select({
      name: products.name,
      variant: products.variant,
      format: products.format,
      unitPrice: orders.unitPriceSnapshot,
      quantity: sql<string>`sum(${orders.quantity})`,
      amount: sql<string>`sum(${orders.lineTotal})`,
    })
    .from(orders)
    .innerJoin(products, eq(orders.productId, products.productId))
    .where(eq(orders.cycleId, cycleId))
    // One row per price: a product repriced between two orders shows both.
    .groupBy(products.productId, orders.unitPriceSnapshot)
    .orderBy(sql`lower(${products.name})`, sql`lower(coalesce(${products.variant}, ''))`, orders.unitPriceSnapshot);
  return rows.map((r) => ({
    name: r.name,
    variant: r.variant,
    format: r.format,
    unitPrice: Number(r.unitPrice),
    quantity: Number(r.quantity),
    amount: Number(r.amount),
  }));
}

export function orderGrandTotal(totals: readonly OrderTotal[]): number {
  return totals.reduce((sum, p) => sum + Math.round(p.amount * 100), 0) / 100;
}

/** The "Solo totali" workbook: one visible sheet, one row per product. */
export async function buildOrderTotals(cycleId: string): Promise<{
  filename: string;
  content: Buffer;
  totals: OrderTotal[];
  grandTotal: number;
}> {
  const [cycle] = await getDb()
    .select({ title: orderCycles.title, supplierName: suppliers.name })
    .from(orderCycles)
    .leftJoin(suppliers, eq(orderCycles.supplierId, suppliers.supplierId))
    .where(eq(orderCycles.cycleId, cycleId))
    .limit(1);
  if (!cycle) throw new Error(t.errors.cycleNotFound);
  const totals = await readOrderTotals(cycleId);
  if (totals.length === 0) throw new Error(t.admin.supplierActions.noOrders);
  const grandTotal = orderGrandTotal(totals);

  const wb = new ExcelJS.Workbook();
  wb.creator = brand.appName;
  wb.created = new Date();
  const ws = wb.addWorksheet(t.csv.totpSheetName, { views: [{ state: "frozen", ySplit: 3 }] });

  ws.mergeCells(1, 1, 1, 6);
  ws.getCell(1, 1).value = t.csv.distintaTitle(cycle.title, cycle.supplierName ?? undefined);
  ws.getCell(1, 1).font = { name: "Calibri", size: 14, bold: true };

  const headers = [
    t.csv.columnProduct,
    t.csv.columnVariant,
    t.csv.columnFormat,
    t.csv.riepColQtyOrdered,
    t.csv.riepColUnitPrice,
    t.csv.totpColAmountTotal,
  ];
  headers.forEach((header, i) => {
    const cell = ws.getCell(3, i + 1);
    cell.value = header;
    cell.font = { name: "Calibri", size: 10, bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: FILL_HEADER } };
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
  });
  [30, 20, 16, 14, 18, 18].forEach((width, i) => {
    ws.getColumn(i + 1).width = width;
  });

  let r = 4;
  for (const p of totals) {
    ws.getRow(r).values = [p.name, p.variant ?? "", p.format ?? "", p.quantity, p.unitPrice, p.amount];
    ws.getCell(r, 5).numFmt = "0.00";
    ws.getCell(r, 6).numFmt = "0.00";
    r++;
  }
  ws.getCell(r, 1).value = t.csv.totalOrder;
  ws.getCell(r, 6).value = { formula: `SUM(F4:F${r - 1})`, result: grandTotal };
  ws.getCell(r, 6).numFmt = "0.00";
  for (let c = 1; c <= 6; c++) {
    ws.getCell(r, c).font = { bold: true };
    ws.getCell(r, c).fill = { type: "pattern", pattern: "solid", fgColor: { argb: FILL_TOTAL } };
  }

  return {
    filename: `${t.csv.totalsFilePrefix}_${slug(cycle.title)}_${slug(cycle.supplierName ?? "")}.xlsx`,
    content: Buffer.from(await wb.xlsx.writeBuffer()),
    totals,
    grandTotal,
  };
}
