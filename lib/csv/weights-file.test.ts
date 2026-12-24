import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { t } from "@/lib/i18n";
import { readKg } from "./cells";
import { findWeights, readWeightsFile, type WeightsProduct } from "./weights-file";

const people = [
  { id: "a1", fullName: "Anna Rossi", shortName: "Anna 1" },
  { id: "a2", fullName: "Anna Bianchi", shortName: "Anna 2" },
  { id: "m", fullName: "Marco Galli", shortName: "Marco" },
  { id: "f", fullName: "Fleur Total", shortName: "Fleur" },
];
const products = [
  { id: "z", name: "Zucca", variant: "Delica", byWeight: true },
  { id: "c", name: "Caciotta", variant: null, byWeight: true },
  { id: "p", name: "Pane", variant: null, byWeight: false },
];
const read = (grid: unknown[][], over: WeightsProduct[] = products, name = "Foglio1") => {
  const { cells, unknown } = findWeights([{ name, grid }], people, over);
  return { cells: Object.fromEntries(cells.map((c) => [`${c.personId} ${c.productId}`, c.kg])), unknown };
};

describe("kilos in a cell", () => {
  it("reads numbers, commas, units and formula results", () => {
    expect([1.72, "1,72", "1.72 kg", "1720 g", "850gr", { formula: "A1", result: 2 }, "1.234,5", 0, ",5"].map(readKg))
      .toEqual([1.72, 1.72, 1.72, 1.72, 0.85, 2, 1234.5, 0, 0.5]);
    expect([null, undefined, "", " ", "-"].map(readKg)).toEqual([null, null, null, null, null]);
    for (const wrong of ["circa 2", "1,7 + 1,8", -1, "12 €", 10_000, { error: "#VALUE!" }]) expect(readKg(wrong)).toBeNaN();
  });
});

describe("the supplier's own file", () => {
  it("reads a list, adds up the pieces and says what it does not know", () => {
    expect(read([
      ["Consegna del 24/12"],
      ["Cliente", "Articolo", "Prezzo €/kg", "Peso previsto", "Peso kg"],
      ["Rossi Anna", "Zucca Delica", 8, 1.5, 1.72],
      ["Rossi Anna", "zucca", 8, 1.5, "1,60"],
      ["Marco", "Caciotta (circa 1 kg)", 12, 1, 0.9],
      ["Marco", "Pane", 4, 1, 1],
      ["Anna", "Zucca", 8, 1.5, 1.5],
      ["Fam. Verdi", "Zucca", 8, 1.5, 1.4],
      ["Marco", "Zucchina", 8, 1.5, 1.1],
      ["Totale", "", "", "", 8.2],
    ])).toEqual({ cells: { "a1 z": 3.32, "m c": 0.9 }, unknown: ["Anna", "Fam. Verdi", "Zucchina"] });
  });

  it("reads names written once above their rows, and the net weight", () => {
    const cells = { "m z": 1.4, "m c": 0.9, "f z": 1.2 };
    expect(read([
      ["Cliente", "Prodotto", "Peso lordo", "Peso netto"],
      ["Marco", "Zucca", 1.5, 1.4],
      [null, "Caciotta", 1, 0.9],
      ["Fleur", "Zucca", 1.3, 1.2],
      [null, null, 3.8, 3.5],
    ])).toEqual({ cells, unknown: [] });
    expect(read([
      ["Prodotto", "Cliente", "Kg"],
      ["Zucca", "Marco", 1.4],
      ["", "Fleur", 1.2],
      ["Caciotta", "Marco", 0.9],
      ["Totale", "", 3.5],
    ])).toEqual({ cells, unknown: [] });
  });

  it("reads a table either way round", () => {
    const cells = { "a1 z": 1.7, "a2 z": 1.4, "f c": 1 };
    expect(read([
      ["Prodotto", "€/kg", "Anna 1", "Anna 2", "Fleur", "Totale"],
      ["Zucca", 8, 1.7, 1.4, null, 3.1],
      ["Caciotta", 12, null, null, 1, 1],
      ["Pane", 4, 1, 1, 1, 3],
      ["Totale", null, 2.7, 2.4, 2, 7.1],
    ])).toEqual({ cells, unknown: [] });
    expect(read([
      ["Nome", "Zucca Delica", "Caciotta"],
      ["Anna Rossi", 1.7, ""],
      ["Bianchi Anna", 1.4, ""],
      ["Fleur Total", "", 1],
      ["Ospite", "", 2],
    ])).toEqual({ cells, unknown: ["Ospite"] });
  });

  it("takes the first words of a product's name when only one starts so", () => {
    const over = ["Limoni non trattati", "Mele Golden", "Mele Fuji"].map((name, i) => ({ id: `${i}`, name, byWeight: true }));
    expect(read([["", "Limoni", "Mele", "Mele Fuji"], ["Marco", 1.1, 2, 3]], over)).toEqual({ cells: { "m 0": 1.1, "m 2": 3 }, unknown: ["Mele"] });
  });

  it("takes the product from the sheet's name, or from the only one paid by weight", () => {
    const list = [["Socio", "Kg"], ["Marco Galli", 1.2]];
    expect(read(list, products, "Caciotta").cells).toEqual({ "m c": 1.2 });
    expect(read(list, products.slice(0, 1)).cells).toEqual({ "m z": 1.2 });
    expect(read(list).cells).toEqual({});
    expect(read([["Socio", "Peso (g)"], ["Marco Galli", 1200]], products, "Zucca").cells).toEqual({ "m z": 1.2 });
  });

  it("does not take our sheet of amounts for kilos, nor count a summary sheet twice", () => {
    expect(read([[t.csv.columnProduct, "Marco", t.csv.columnTotalProduct], ["Zucca", 12, 12]]).cells).toEqual({});
    const grid = [["", "Marco"], ["Zucca", 1.3]];
    expect(findWeights([{ name: "a", grid }, { name: "b", grid }], people, products).cells).toEqual([{ personId: "m", productId: "z", kg: 1.3 }]);
  });

  it("opens an Excel file, and says so when it cannot", async () => {
    const book = new ExcelJS.Workbook();
    const ws = book.addWorksheet("Pesi");
    ws.getCell("C5").value = "Marco";
    ws.getCell("B7").value = { richText: [{ text: "Zuc" }, { text: "ca" }] };
    ws.getCell("C7").value = 1.31;
    const file = Buffer.from(await book.xlsx.writeBuffer());
    expect(await readWeightsFile(file, "pesi.xlsx", "c1", people, products)).toEqual({ cells: [{ personId: "m", productId: "z", kg: 1.31 }], unknown: [] });
    expect(await readWeightsFile(Buffer.from("PKx"), "pesi.xlsx", "c1", people, products)).toHaveProperty("error");
  });
});
