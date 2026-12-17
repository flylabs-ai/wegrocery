import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { parseChangelog } from "@/lib/changelog";
import { parseNews } from "@/lib/news";
import { ChangelogView } from "./changelog-view";
import { NewsView } from "./news-view";

const versions = parseChangelog(`## [1.2.0] - 2026-05-14

### Added
- Visible entry
- [tech] Technical entry`);

it("shows technical notes only when requested and keeps the selected language", () => {
  const render = (showTechnical: boolean) =>
    renderToStaticMarkup(<ChangelogView versions={versions} lang="en" showTechnical={showTechnical} />);
  expect(render(false)).toContain("Visible entry");
  expect(render(false)).not.toContain("Technical entry");
  expect(render(false)).toContain("lang=en&amp;tech=1");
  expect(render(true)).toContain("Technical entry");
});

it("renders the digest for both readers and shows release details only to admins", () => {
  const digests = parseNews(`## [2026-06-01] Maggio 2026
Versioni: 1.1.0 - 1.2.0

*Novità del mese.*

### In evidenza
- 📊 **Riepilogo.** Tutti gli ordini.`);
  const render = (viewer: "member" | "admin") =>
    renderToStaticMarkup(<NewsView digests={digests} versions={versions} lang="it" viewer={viewer} />);
  expect(render("member")).toContain("Tutti gli ordini");
  expect(render("member")).not.toContain("Technical entry");
  expect(render("admin")).toContain("Technical entry");
});
