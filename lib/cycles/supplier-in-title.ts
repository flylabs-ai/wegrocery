// Cycle titles often carry the supplier's name already ("Miele (Biella) -
// APICOLTURA BOSCHETTI - Dic. 2026"): writing it again next to the title only
// repeats it. Pure, shared by the order page, the cycle chooser and Home.

function fold(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** True when `title` already says `supplierName` (case, accents, punctuation and spacing ignored). */
export function titleMentionsSupplier(title: string, supplierName: string | null | undefined): boolean {
  const name = fold(supplierName ?? "");
  if (!name) return false;
  return ` ${fold(title)} `.includes(` ${name} `);
}

/** The supplier's name to show under a cycle's title, or null when the title already has it. */
export function supplierBesideTitle(title: string, supplierName: string | null | undefined): string | null {
  const name = supplierName?.trim();
  if (!name) return null;
  return titleMentionsSupplier(title, name) ? null : name;
}
