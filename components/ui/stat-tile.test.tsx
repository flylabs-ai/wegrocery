import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { StatTile } from "./stat-tile";

it("shows label, value and hint on a neutral surface", () => {
  const html = renderToStaticMarkup(<StatTile label="Members" value={22} hint="last 3 cycles" />);
  for (const text of ["Members", "22", "last 3 cycles"]) expect(html).toContain(text);
  expect(html).toContain('data-slot="stat-tile"');
  expect(html).toContain("bg-card");
  expect(html).not.toContain("bg-primary");
});

it("hides the icon from screen readers and omits an empty hint", () => {
  const Icon = (props: { className?: string; "aria-hidden"?: boolean }) => <svg {...props} />;
  const html = renderToStaticMarkup(<StatTile label="Members" value="22" icon={Icon} />);
  expect(html).toMatch(/<svg[^>]*aria-hidden="true"/);
  expect(html).not.toContain("text-muted-foreground");
});
