// Email-only parts of a notification under its sentence (kit email 2.2): an
// amounts summary whose rows add up to the total, and short "what happens
// next" lists. The in-app notification keeps the sentence alone.

export type EmailRow = { label: string; value: string };

export type EmailSection = {
  /** A small label above the section ("Cosa hai pagato"). */
  title?: string | null;
  rows?: readonly EmailRow[];
  /** The bold last row, under a rule. */
  total?: EmailRow | null;
  bullets?: readonly (string | null | false | undefined)[];
};

const clean = (s: string): string => s.replace(/\s+/g, " ").trim();

/** The sections as text paragraphs: "## Titolo", "| Etichetta: valore", "|= Totale: valore", "• punto". */
export function emailSectionsText(sections: readonly EmailSection[] | null | undefined): string[] {
  return (sections ?? []).flatMap((s) => {
    const rows = (s.rows ?? []).map((r) => `| ${clean(r.label)}: ${clean(r.value)}`);
    if (s.total) rows.push(`|= ${clean(s.total.label)}: ${clean(s.total.value)}`);
    const bullets = (s.bullets ?? []).filter((b): b is string => Boolean(b && b.trim())).map((b) => `• ${clean(b)}`);
    const blocks = [rows, bullets].filter((b) => b.length > 0);
    if (blocks.length === 0) return [];
    // The title heads the first block; a section with both rows and bullets is two paragraphs.
    const head = s.title ? [`## ${clean(s.title)}`] : [];
    return blocks.map((b, i) => [...(i === 0 ? head : []), ...b].join("\n"));
  });
}
