import type { ExportCopy } from "@/lib/i18n/data-export";
import { csvFile, type CsvDialect } from "./csv";
import { EXPORT_TABLE_NAMES, exportSpec } from "./tables";
import type { ExportRows } from "./read";

/** The text file that explains the export, CRLF ended for Windows' Notepad. */
export function readmeFile(
  copy: ExportCopy,
  input: { group: string; version: string; now: Date; rows: ExportRows },
): string {
  const when = input.now.toISOString().slice(0, 16).replace("T", " ");
  const bullets = (lines: readonly string[]) => lines.map((line) => `- ${line}`);
  const lines = [
    copy.title(input.group),
    copy.made(when, input.version),
    "",
    copy.privacy,
    "",
    copy.openTitle.toUpperCase(),
    ...bullets(copy.open),
    "",
    copy.balanceTitle.toUpperCase(),
    ...bullets(copy.balance),
    "",
    copy.tablesTitle.toUpperCase(),
    ...EXPORT_TABLE_NAMES.map((table) => `- ${table}.csv: ${copy.tables[table]} (${copy.rows(input.rows[table].length)})`),
    "",
    copy.leftOutTitle.toUpperCase(),
    copy.leftOut,
  ];
  return `\ufeff${lines.join("\r\n")}\r\n`;
}

/** Every table and column with its type, to read or load the files elsewhere. */
export function columnsFile(copy: ExportCopy, dialect: CsvDialect): string {
  const [table, column, kind] = copy.columnsHeader;
  return csvFile(
    { [table]: "text", [column]: "text", [kind]: "text" },
    EXPORT_TABLE_NAMES.flatMap((name) => Object.entries(exportSpec(name).columns).map(([c, k]) => [name, c, k])),
    dialect,
  );
}
