import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseChangelog } from "./changelog";
import {
  NEWS_FILES,
  compareVersions,
  currentNewsFor,
  currentNewsShape,
  hasAdminItems,
  hasUnseenNews,
  lintCurrentNews,
  lintNews,
  monthNames,
  newsFor,
  newsShape,
  parseCurrentNews,
  parseNews,
  versionsOf,
} from "./news";

const SAMPLE = `# Novità

Preamble that must be dropped.

## [2026-12-01] Novembre 2026
Versioni: 0.25.0 - 0.36.2

*Vedi tutto in un colpo d'occhio.*

### In evidenza
- 📊 **Nuova Panoramica.** Tutte le piattaforme mese per mese.
- ⚡ **Bozze più veloci.** Pronte in pochi minuti.

### Anche
- 📬 **Riepilogo del mese.** Via email.

### Correzioni
- Le date restano aperte.

## [2026-11-02] Ottobre 2026
Versioni: 0.20.0 - 0.24.9

### In evidenza
- 🌙 **Tema scuro.**
`;

describe("parseNews", () => {
  const digests = parseNews(SAMPLE);

  it("reads digests, dates, titles, version ranges and taglines", () => {
    expect(digests.map((d) => [d.date, d.title, d.fromVersion, d.toVersion])).toEqual([
      ["2026-12-01", "Novembre 2026", "0.25.0", "0.36.2"],
      ["2026-11-02", "Ottobre 2026", "0.20.0", "0.24.9"],
    ]);
    expect(digests[0].tagline).toBe("Vedi tutto in un colpo d'occhio.");
    expect(digests[1].tagline).toBeNull();
  });

  it("splits items into emoji, bold title and body, by section", () => {
    expect(digests[0].highlights[0]).toEqual({ emoji: "📊", title: "Nuova Panoramica", body: "Tutte le piattaforme mese per mese.", audience: "all" });
    expect(digests[0].also).toHaveLength(1);
    expect(digests[0].fixes[0]).toEqual({ emoji: null, title: "", body: "Le date restano aperte.", audience: "all" });
    expect(digests[1].highlights[0].title).toBe("Tema scuro");
  });

  it("reads English headings too", () => {
    const en = parseNews("## [2026-11-18] Late November\nVersions: 1.0.0 - 1.2.0\n\n### Highlights\n- **A.** b\n\n### Also\n- **C.** d\n\n### Fixes\n- e\n");
    expect(newsShape(en)).toEqual(["2026-11-18 1.0.0-1.2.0 1/1/1"]);
  });
});

describe("lintNews", () => {
  it("accepts a digest that follows the rules", () => {
    expect(lintNews(parseNews(SAMPLE))).toEqual([]);
  });

  it("flags too many highlights, long text, internal terms, code and missing versions", () => {
    const bad = parseNews(`## [2026-12-01] Dicembre

### In evidenza
- **Uno.** a
- **Due.** b
- **Tre.** c
- **Quattro.** d
- **Un titolo davvero troppo lungo per essere letto al volo.** e
- **Sicurezza.** La Content Security Policy ora blocca gli script.
- **Script.** \`scripts/check.mjs\` gira ogni notte.

### Varie
- x
`);
    const problems = lintNews(bad).join("\n");
    expect(problems).toMatch(/7 highlights/);
    expect(problems).toMatch(/missing "Versioni/);
    expect(problems).toMatch(/unknown section "Varie"/);
    expect(problems).toMatch(/title over 8 words/);
    expect(problems).toMatch(/internal term "Content Security Policy"/);
    expect(problems).toMatch(/technical content belongs in the CHANGELOG/);
  });

  it("wants digests newest first and one per date", () => {
    const md = "## [2026-11-01] A\nVersioni: 1.0.0 - 1.0.0\n\n### In evidenza\n- **A.** a\n\n## [2026-11-15] B\nVersioni: 1.1.0 - 1.1.0\n\n### In evidenza\n- **B.** b\n";
    expect(lintNews(parseNews(md))).toContain("[2026-11-15] digests must be newest first");
  });

  it("matches internal terms as whole words only", () => {
    const md = "## [2026-11-01] A\nVersioni: 1.0.0 - 1.0.0\n\n### In evidenza\n- **Rapido.** Kitchen e repository.\n";
    expect(lintNews(parseNews(md))).toEqual(['[2026-11-01] uses the internal term "repository"']);
  });
});

describe("newsFor", () => {
  const md = `## [2026-12-01] Novembre
Versioni: 1.0.0 - 1.2.0

### In evidenza
- 📅 **Calendario.** Vedi quando ordinare.
- [admin] 📦 **Registro dei ritiri.** Spunta chi ha ritirato.

### Anche
- [ADMIN] 👥 **Referente ordini.** Un socio gestisce i cicli.

### Correzioni
- [admin] La distinta non azzera la spedizione.
- Il carrello non perde le modifiche.

## [2026-11-01] Ottobre
Versioni: 0.9.0 - 0.9.9

### In evidenza
- [admin] 🧭 **Guida admin.** I passi di ogni ciclo.
`;
  const digests = parseNews(md);

  it("reads the [admin] tag, in any case, and strips it from the text", () => {
    expect(digests[0].highlights[1]).toEqual({ emoji: "📦", title: "Registro dei ritiri", body: "Spunta chi ha ritirato.", audience: "admin" });
    expect(digests[0].also[0].audience).toBe("admin");
    expect(digests[0].fixes[0]).toEqual({ emoji: null, title: "", body: "La distinta non azzera la spedizione.", audience: "admin" });
    expect(hasAdminItems(digests[0])).toBe(true);
  });

  it("gives admins everything", () => {
    expect(newsFor(digests, "admin")).toBe(digests);
  });

  it("gives members only their items, and drops a digest left empty", () => {
    const member = newsFor(digests, "member");
    expect(member).toHaveLength(1);
    expect(member[0].highlights.map((i) => i.title)).toEqual(["Calendario"]);
    expect(member[0].also).toEqual([]);
    expect(member[0].fixes.map((i) => i.body)).toEqual(["Il carrello non perde le modifiche."]);
    expect(member.some(hasAdminItems)).toBe(false);
  });

  it("keeps the badge off for members when the newest digest is admin only", () => {
    const adminOnly = parseNews(`## [2026-12-01] Dicembre\nVersioni: 1.3.0 - 1.3.0\n\n### In evidenza\n- [admin] **Cassa.** x\n\n${md.split("\n").slice(14).join("\n")}`);
    const today = new Date("2026-12-03T10:00:00Z");
    expect(hasUnseenNews(newsFor(adminOnly, "member"), "2026-11-01", today)).toBe(false);
    expect(hasUnseenNews(newsFor(adminOnly, "admin"), "2026-11-01", today)).toBe(true);
  });

  it("compares the admin tags across languages", () => {
    const en = parseNews(md.replace("- 📅 **Calendario.**", "- [admin] 📅 **Calendario.**"));
    expect(newsShape(en)).not.toEqual(newsShape(digests));
    expect(newsShape(digests)[0]).toBe("2026-12-01 1.0.0-1.2.0 2/1/2 admin -a/a/a-");
  });
});

describe("versionsOf", () => {
  const versions = parseChangelog(
    ["## [Unreleased]\n\n### Added\n- next", "## [0.37.0] - 2026-11-20\n\n### Added\n- a", "## [0.36.2] - 2026-11-18\n\n### Fixed\n- b", "## [0.30.0] - 2026-11-17\n\n### Added\n- [tecnico] c", "## [0.24.9] - 2026-11-15\n\n### Added\n- d"].join("\n\n"),
  );

  it("returns the released versions in the digest's range, newest first", () => {
    const [digest] = parseNews(SAMPLE);
    expect(versionsOf(digest, versions).map((v) => v.version)).toEqual(["0.36.2", "0.30.0"]);
  });

  it("compares versions numerically", () => {
    expect(compareVersions("0.10.0", "0.9.9")).toBeGreaterThan(0);
    expect(compareVersions("1.52.3", "1.52.3")).toBe(0);
  });
});

describe("hasUnseenNews", () => {
  const digests = parseNews(SAMPLE);
  const today = new Date("2026-12-03T10:00:00Z");

  it("shows the badge until the newest digest has been opened", () => {
    expect(hasUnseenNews(digests, "2026-11-02", today)).toBe(true);
    expect(hasUnseenNews(digests, "2026-12-01", today)).toBe(false);
  });

  it("greets a new account only with a recent digest", () => {
    expect(hasUnseenNews(digests, undefined, today)).toBe(true);
    expect(hasUnseenNews(digests, undefined, new Date("2027-02-20T00:00:00Z"))).toBe(false);
    expect(hasUnseenNews([], undefined, today)).toBe(false);
  });
});

describe("month in progress (2.2)", () => {
  const md = `# Novità

## [in-corso] Dicembre 2026
Versioni: 0.37.0 - 0.39.1

- 🔔 **Avvisi più chiari.** Vedi subito cosa è cambiato.
- [admin] 💳 **Fatture scaricabili.** Le trovi in Account.

${SAMPLE.split("\n").slice(4).join("\n")}`;

  it("is read apart from the digests, which stay the same", () => {
    expect(parseNews(md).map((d) => d.date)).toEqual(["2026-12-01", "2026-11-02"]);
    const current = parseCurrentNews(md);
    expect(current).toMatchObject({ title: "Dicembre 2026", fromVersion: "0.37.0", toVersion: "0.39.1", misplaced: false, count: 1 });
    expect(current?.items.map((i) => [i.title, i.audience])).toEqual([
      ["Avvisi più chiari", "all"],
      ["Fatture scaricabili", "admin"],
    ]);
    expect(parseCurrentNews(SAMPLE)).toBeNull();
  });

  it("reads the English tag too", () => {
    expect(parseCurrentNews("## [in-progress] December 2026\n\n- **A.** b\n")?.title).toBe("December 2026");
  });

  it("never lights the badge: the badge reads only digests", () => {
    const today = new Date("2026-12-10T10:00:00Z");
    expect(hasUnseenNews(parseNews(md), "2026-12-01", today)).toBe(false);
  });

  it("filters admin items for members and disappears when empty", () => {
    const current = parseCurrentNews(md);
    expect(currentNewsFor(current, "admin")).toBe(current);
    expect(currentNewsFor(current, "member")?.items.map((i) => i.title)).toEqual(["Avvisi più chiari"]);
    const adminOnly = parseCurrentNews("## [in-corso] Dicembre 2026\n\n- [admin] **Cassa.** x\n");
    expect(currentNewsFor(adminOnly, "member")).toBeNull();
    expect(currentNewsFor(null, "admin")).toBeNull();
  });

  it("names the month and the next one", () => {
    expect(monthNames("Dicembre 2026", "it")).toEqual({ month: "dicembre", next: "gennaio" });
    expect(monthNames("Dicembre 2026", "en")).toEqual({ month: "December", next: "January" });
    expect(monthNames("May 2027", "it")).toEqual({ month: "maggio", next: "giugno" });
    expect(monthNames("Novità", "it")).toBeNull();
  });

  it("accepts a section that follows the rules", () => {
    expect(lintCurrentNews(parseCurrentNews(md), parseNews(md))).toEqual([]);
  });

  it("flags a misplaced, sectioned, overlapping or stale section", () => {
    const bad = `${SAMPLE}\n## [in-corso] Novembre 2026\nVersioni: 0.30.0 - 0.38.0\n\n### In evidenza\n- **Un titolo davvero troppo lungo per essere letto al volo.** x\n- **Script.** Gira ogni notte sul server di deploy.\n`;
    const problems = lintCurrentNews(parseCurrentNews(bad), parseNews(bad)).join("\n");
    expect(problems).toMatch(/must come before every digest/);
    expect(problems).toMatch(/no sections inside, found "In evidenza"/);
    expect(problems).toMatch(/already in the digest up to 0.36.2/);
    expect(problems).toMatch(/the digest of Novembre 2026 is out/);
    expect(problems).toMatch(/title over 8 words/);
    expect(problems).toMatch(/internal term "deploy"/);
  });

  it("wants one section, with items and a month", () => {
    const two = "## [in-corso] Dicembre 2026\n\n- **A.** a\n\n## [in-corso] Dicembre 2026\n\n- **B.** b\n";
    expect(lintCurrentNews(parseCurrentNews(two)).join("\n")).toMatch(/2 month-in-progress sections/);
    const empty = parseCurrentNews("## [in-corso] Questo mese\n");
    expect(lintCurrentNews(empty).join("\n")).toMatch(/must name the month[\s\S]*empty/);
  });

  it("compares versions, count and admin tags across languages", () => {
    const en = parseCurrentNews(md.replace("[in-corso] Dicembre", "[in-progress] December"));
    expect(currentNewsShape(en)).toBe(currentNewsShape(parseCurrentNews(md)));
    expect(currentNewsShape(parseCurrentNews(md))).toBe("0.37.0-0.39.1 2 -a");
    expect(currentNewsShape(null)).toBe("none");
  });
});

// The app's own digest files (in the kit, the examples): both languages follow
// the writing rules of Playbook 4.7 and have the same shape. ROOT is the app
// root, one folder above lib/.
const EXAMPLES = join(import.meta.dirname, "examples");
const ROOT = existsSync(EXAMPLES) ? EXAMPLES : join(import.meta.dirname, "..");

describe.runIf(existsSync(join(ROOT, NEWS_FILES.it)))("the app's digests", () => {
  const read = (file: string) => parseNews(readFileSync(join(ROOT, file), "utf8"));

  it("follow the writing rules", () => {
    expect(lintNews(read(NEWS_FILES.it))).toEqual([]);
    expect(lintNews(read(NEWS_FILES.en))).toEqual([]);
  });

  it("have the same digests and items in both languages", () => {
    expect(newsShape(read(NEWS_FILES.it))).toEqual(newsShape(read(NEWS_FILES.en)));
  });

  const readCurrent = (file: string) => parseCurrentNews(readFileSync(join(ROOT, file), "utf8"));

  it("keep the month in progress (if any) to the rules, the same in both languages", () => {
    expect(lintCurrentNews(readCurrent(NEWS_FILES.it), read(NEWS_FILES.it))).toEqual([]);
    expect(lintCurrentNews(readCurrent(NEWS_FILES.en), read(NEWS_FILES.en))).toEqual([]);
    expect(currentNewsShape(readCurrent(NEWS_FILES.it))).toBe(currentNewsShape(readCurrent(NEWS_FILES.en)));
  });
});
