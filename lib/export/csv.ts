import type { Locale } from "@/lib/brand/types";
import type { ColumnKind } from "./tables";

// CSV a spreadsheet opens well in the group's language: UTF-8 with BOM, CRLF,
// and the separators Excel expects there (";" and decimal comma, or "," and
// decimal point in English).

export type CsvDialect = { delimiter: ";" | ","; decimal: "," | "." };

export const csvDialect = (locale: Locale): CsvDialect =>
  locale === "en" ? { delimiter: ",", decimal: "." } : { delimiter: ";", decimal: "," };

export const CSV_BOM = "\ufeff";

// What a spreadsheet could read as a formula, plus the apostrophe itself so
// that removing the first one always gives the original text back.
const NEEDS_APOSTROPHE = /^[=+\-@\t\r']/;

/** One value, as text from the database, ready for its cell. The apostrophe goes by kind: a negative number stays a number. */
export function csvCell(value: string | null, kind: ColumnKind, dialect: CsvDialect): string {
  if (value === null) return "";
  let text = value;
  if (kind === "decimal") text = value.replace(".", dialect.decimal);
  else if ((kind === "text" || kind === "json") && NEEDS_APOSTROPHE.test(value)) text = `'${value}`;
  return text.includes(dialect.delimiter) || /["\r\n]/.test(text)
    ? `"${text.replaceAll('"', '""')}"`
    : text;
}

/** A whole file: the header, then one line per row. */
export function csvFile(
  columns: Record<string, ColumnKind>,
  rows: ReadonlyArray<ReadonlyArray<string | null>>,
  dialect: CsvDialect,
): string {
  const kinds = Object.values(columns);
  const lines = [
    Object.keys(columns).join(dialect.delimiter),
    ...rows.map((row) => row.map((value, i) => csvCell(value, kinds[i], dialect)).join(dialect.delimiter)),
  ];
  return `${CSV_BOM}${lines.join("\r\n")}\r\n`;
}
