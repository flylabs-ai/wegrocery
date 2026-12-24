import ExcelJS from "exceljs";
import { t } from "@/lib/i18n";
import { norm, plainCell, readKg } from "./cells";
import { collectViaMeta, decodeCsvText, detectFormat, excelSource, parseCsv } from "./distinta-parser";
import { parseOds } from "./ods-reader";

// The kg a supplier sends back in a file, ours or their own, matched to who
// ordered what. Nothing is written here: "Pesate" fills its fields with them
// and the admin reviews every line (components/admin/weighings.tsx).

export type WeightsPerson = { id: string; fullName: string; shortName?: string };
export type WeightsProduct = { id: string; name: string; variant?: string | null; byWeight: boolean };
export type FoundWeights = {
  cells: { personId: string; productId: string; kg: number }[];
  /** Names and values the file has and nobody could be matched to. */
  unknown: string[];
};

type Grid = readonly (readonly unknown[])[];
type Lookup = (value: unknown) => { id: string } | "ambiguous" | undefined;

const text = (value: unknown) => String(plainCell(value) ?? "").trim();
const HEADER_ROWS = 50;
const KG_HEADER = /(^|[^a-z])(kg|chil[io]|kilos?|kilogram\w*|pes[oi]|pesat[ae]|weights?|poids|pesada)([^a-z]|$)/;
const NET = /nett|(^|[^a-z])net([^a-z]|$)/;
// Rows and columns that are no member and no product.
const OTHER = /total|spediz|shipping|envio|livraison/;
const NOT_WEIGHED = /€|eur|prezz|price|prec|prix|\/ ?kg|previst|expected|prevu|ordin|order|pedid|command|total/;

function lookup(entries: Iterable<[string, string]>): Lookup {
  const ids = new Map<string, Set<string>>();
  for (const [name, id] of entries) {
    const key = norm(name);
    if (key) ids.set(key, (ids.get(key) ?? new Set()).add(id));
  }
  return (value) => {
    const written = text(value);
    // "Zucca Delica (circa 1,5 kg)" is still the pumpkin.
    const found = ids.get(norm(written)) ?? ids.get(norm(written.replace(/\([^)]*\)/g, " ")));
    if (!found) return undefined;
    return found.size > 1 ? "ambiguous" : { id: [...found][0] };
  };
}

// Full name in either order, the "Solo nomi" label, or a first name only one
// person of this order has. Two people answering to a name match neither.
function personLookup(people: readonly WeightsPerson[]): Lookup {
  return lookup(people.flatMap(({ id, fullName, shortName }): [string, string][] => {
    const words = fullName.trim().split(/\s+/);
    return [
      [fullName, id],
      [[...words.slice(1), words[0]].join(" "), id],
      [[words.at(-1), ...words.slice(0, -1)].join(" "), id],
      [words[0], id],
      [shortName ?? "", id],
    ];
  }));
}

// The name, with or without the variety. Failing that its first words, when no
// other product of the cycle starts with them: "Limoni" for "Limoni non trattati".
function productLookup(products: readonly WeightsProduct[]): Lookup {
  const named = lookup(products.flatMap((p): [string, string][] => [[p.name, p.id], [`${p.name} ${p.variant ?? ""}`, p.id]]));
  const started = lookup(products.flatMap((p) => {
    const words = p.name.trim().split(/\s+/);
    return words.map((_, i): [string, string] => [words.slice(0, i + 1).join(" "), p.id]);
  }));
  return (value) => named(value) ?? started(value);
}

const matched = (hit: ReturnType<Lookup>): hit is { id: string } => typeof hit === "object";

/** The column, below `from`, where most cells match. */
function bestColumn(grid: Grid, from: number, find: Lookup): number {
  const hits = new Map<number, number>();
  for (const row of grid.slice(from)) {
    row.forEach((cell, c) => {
      if (find(cell)) hits.set(c, (hits.get(c) ?? 0) + 1);
    });
  }
  return [...hits].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? -1;
}

/** Reads the kg out of plain grids: a list (member, product, kg) or a table (members by products, either way round). */
export function findWeights(
  sheets: readonly { name: string; grid: Grid }[],
  people: readonly WeightsPerson[],
  products: readonly WeightsProduct[],
): FoundWeights {
  const findPerson = personLookup(people);
  const findProduct = productLookup(products);
  const weighed = products.filter((p) => p.byWeight);
  const isWeighed = new Set(weighed.map((p) => p.id));
  const found = new Map<string, FoundWeights["cells"][number]>();
  const unknown = new Set<string>();

  for (const { name, grid } of sheets) {
    // The same pair on a second sheet is a summary, not a second piece.
    const here = new Map<string, FoundWeights["cells"][number]>();
    const read = (person: unknown, product: unknown, raw: unknown, implied?: string) => {
      const kg = readKg(raw);
      if (kg === null) return;
      const who = findPerson(person);
      const what = implied ? { id: implied } : findProduct(product);
      if (matched(what) && !isWeighed.has(what.id)) return;
      const label = [text(person), implied ? "" : text(product)].filter(Boolean).join(", ");
      if (Number.isNaN(kg)) {
        if (matched(who) && matched(what)) unknown.add(`${label}: ${text(raw)}`);
        return;
      }
      if (!matched(who) || !matched(what)) {
        const written = text(matched(who) ? product : person);
        if (written && !OTHER.test(norm(written))) unknown.add(written);
        return;
      }
      const key = `${who.id} ${what.id}`;
      // Two pieces weighed one by one add up.
      const kgSoFar = here.get(key)?.kg ?? 0;
      here.set(key, { personId: who.id, productId: what.id, kg: Math.round((kgSoFar + kg) * 1000) / 1000 });
    };

    const onSheet = findProduct(name);
    const implied = weighed.length === 1 ? weighed[0].id : matched(onSheet) && isWeighed.has(onSheet.id) ? onSheet.id : undefined;
    if (!readList(grid, findPerson, findProduct, implied, read)) readTable(grid, findPerson, findProduct, read);
    for (const [key, cell] of here) if (!found.has(key)) found.set(key, cell);
  }
  return { cells: [...found.values()], unknown: [...unknown].filter(Boolean) };
}

type Read = (person: unknown, product: unknown, raw: unknown, implied?: string) => void;

function readList(grid: Grid, findPerson: Lookup, findProduct: Lookup, implied: string | undefined, read: Read): boolean {
  for (let r = 0; r < Math.min(grid.length, HEADER_ROWS); r++) {
    const header = grid[r].map((cell) => (typeof plainCell(cell) === "string" ? norm(text(cell)) : ""));
    const kgCols = header.flatMap((h, c) => (KG_HEADER.test(h) && !NOT_WEIGHED.test(h) ? [c] : []));
    // Gross and net side by side: members pay the net.
    const kgCol = kgCols.find((c) => NET.test(header[c])) ?? kgCols[0] ?? -1;
    if (kgCol < 0) continue;
    const personCol = bestColumn(grid, r + 1, findPerson);
    const productCol = bestColumn(grid, r + 1, findProduct);
    if (personCol < 0 || (productCol < 0 && !implied)) continue;
    const grams = /\((g|gr)\)|gramm/.test(header[kgCol]);
    // A name written once above its rows goes for the ones below too, but a row
    // with neither name is a total.
    let person: unknown, product: unknown;
    for (const row of grid.slice(r + 1)) {
      const value = plainCell(row[kgCol]);
      if (productCol < 0 ? !text(row[personCol]) : !text(row[personCol]) && !text(row[productCol])) continue;
      if (text(row[personCol])) person = row[personCol];
      if (productCol >= 0 && text(row[productCol])) product = row[productCol];
      read(person, productCol < 0 ? "" : product, grams && typeof value === "number" ? value / 1000 : value,
        productCol < 0 ? implied : undefined);
    }
    return true;
  }
  return false;
}

function readTable(grid: Grid, findPerson: Lookup, findProduct: Lookup, read: Read): void {
  // The header is the row with the most members, or the most products.
  let best = { row: -1, hits: 0, people: true };
  grid.slice(0, HEADER_ROWS).forEach((row, r) => {
    for (const people of [true, false]) {
      const hits = row.filter((cell) => (people ? findPerson : findProduct)(cell)).length;
      if (hits > best.hits) best = { row: r, hits, people };
    }
  });
  if (best.row < 0) return;
  const header = grid[best.row];
  // Our own sheet of amounts, saved without its hidden part: euros, not kg.
  if (header.some((cell) => norm(text(cell)) === norm(t.csv.columnTotalProduct))) return;
  const labelCol = bestColumn(grid, best.row + 1, best.people ? findProduct : findPerson);
  if (labelCol < 0) return;
  const findTitle = best.people ? findPerson : findProduct;
  // Descriptive columns (variety, format, price) sit before the first match.
  const first = header.findIndex((cell) => findTitle(cell));
  header.forEach((title, c) => {
    if (c < first || c === labelCol || !text(title)) return;
    if (!findTitle(title) && NOT_WEIGHED.test(norm(text(title)))) return;
    for (const row of grid.slice(best.row + 1)) {
      const label = row[labelCol];
      if (!text(label)) continue;
      if (best.people) read(title, label, row[c]);
      else read(label, title, row[c]);
    }
  });
}

/** `error` is a message for the admin: a file that does not open, or a sheet of another cycle. */
export async function readWeightsFile(
  file: Buffer,
  fileName: string | undefined,
  cycleId: string,
  people: readonly WeightsPerson[],
  products: readonly WeightsProduct[],
): Promise<FoundWeights | { error: string }> {
  try {
    const format = detectFormat(file, fileName);
    if (format === "csv") {
      return findWeights([{ name: fileName?.replace(/\.csv$/i, "") ?? "", grid: parseCsv(decodeCsvText(file)) }], people, products);
    }
    let source: Parameters<typeof collectViaMeta>[0];
    let sheets: { name: string; grid: Grid }[];
    if (format === "ods") {
      const book = parseOds(file);
      source = book;
      sheets = book.grids();
    } else {
      const book = new ExcelJS.Workbook();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await book.xlsx.load(file as any);
      source = excelSource(book);
      sheets = book.worksheets.filter((ws) => ws.state === "visible").map((ws) => {
        const grid: unknown[][] = [];
        ws.eachRow((row, r) => {
          const cells: unknown[] = [];
          row.eachCell((cell, c) => { cells[c - 1] = cell.value; });
          grid[r - 1] = Array.from(cells);
        });
        return { name: ws.name, grid: Array.from(grid, (row) => row ?? []) };
      });
    }
    // Our own sheet says which cell is whose: no name to match.
    if (source.sheet("_meta")) {
      const own = collectViaMeta(source, cycleId);
      if (own.errors.length > 0) return { error: own.errors[0] };
      const cells: FoundWeights["cells"] = [];
      const unknown: string[] = [];
      for (const { productId, memberId, raw } of own.weights) {
        const kg = readKg(raw);
        if (kg === null) continue;
        if (Number.isNaN(kg)) unknown.push(text(raw));
        else cells.push({ personId: memberId, productId, kg });
      }
      return { cells, unknown };
    }
    return findWeights(sheets, people, products);
  } catch (e) {
    return { error: t.errors.distintaOpenError(e instanceof Error ? e.message : "") };
  }
}
