import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

// React renders a <title> with several children (`{a}: {b}`) empty on the
// server and full in the browser: error #418, and the page is drawn twice.
// It broke Statistiche (the tooltips of the chart). One string only.
it("gives every <title> a single child", () => {
  const broken: string[] = [];
  for (const root of ["app", "components"]) {
    for (const file of readdirSync(root, { recursive: true }) as string[]) {
      if (!file.endsWith(".tsx")) continue;
      for (const [, body] of readFileSync(`${root}/${file}`, "utf8").matchAll(/<title>([\s\S]*?)<\/title>/g)) {
        const text = body.trim();
        if (!/^(\{`[^`]*`\}|\{[^{}]*\}|[^{}]*)$/.test(text)) broken.push(`${root}/${file}`);
      }
    }
  }
  expect(broken).toEqual([]);
});
