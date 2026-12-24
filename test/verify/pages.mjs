// Opens each page as a signed-in user, at three widths in light and dark, and
// reports what a person would call broken: an error answer, a jump to another
// page, a script error, content wider than the window. Whether it looks right
// is for whoever reads the screenshots.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";

const WIDTHS = [390, 820, 1280];
const THEMES = ["light", "dark"];

// Claude's cloud containers carry one Chromium, not the build this Playwright
// version would download. Undefined means Playwright's own.
export function chromiumPath() {
  return existsSync(chromium.executablePath()) ? undefined : ["/opt/pw-browsers/chromium"].find((path) => existsSync(path));
}

// The demo's one-click buttons (DEMO_MODE), in Italian or English.
const BUTTONS = { member: /as User|come Utente/i, admin: /as Admin|come Admin/i };

async function signIn(browser, origin, as) {
  const context = await browser.newContext({ reducedMotion: "reduce", locale: "it-IT" });
  const page = await context.newPage();
  await page.goto(`${origin}/login`);
  await page.getByRole("button", { name: BUTTONS[as] }).first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 60_000 });
  await page.close();
  return context;
}

export async function checkPages({ origin, shots, as, pages }) {
  if (as !== undefined && !(as in BUTTONS)) throw new Error("--as takes member or admin");
  const browser = await chromium.launch({ executablePath: chromiumPath() });
  try {
    const problems = [];
    for (const who of Object.keys(BUTTONS)) {
      const own = pages.filter((path) => (as ?? (path.startsWith("/admin") ? "admin" : "member")) === who);
      if (own.length === 0) continue;
      const context = await signIn(browser, origin, who);
      // Light and dark side by side: twice as fast, and the server keeps up.
      const byTheme = await Promise.all(THEMES.map((theme) => checkTheme(context, theme, { origin, pages: own, shots })));
      problems.push(...byTheme.flat());
      await context.close();
    }
    return problems;
  } finally {
    await browser.close();
  }
}

async function checkTheme(context, theme, { origin, pages, shots }) {
  const problems = [];
  for (const path of pages) {
    const page = await context.newPage();
    await page.emulateMedia({ colorScheme: theme });
    const errors = new Set();
    page.on("pageerror", (error) => errors.add(error.message.split("\n")[0]));
    page.on("console", (message) => { if (message.type() === "error") errors.add(message.text().split("\n")[0]); });
    for (const width of WIDTHS) {
      const where = `${path} ${width}px ${theme}`;
      await page.setViewportSize({ width, height: width < 700 ? 844 : 900 });
      const response = await page.goto(origin + path, { waitUntil: "load" });
      await page.waitForTimeout(400);
      if (!response?.ok()) problems.push(`${where}: answered ${response?.status()}`);
      const landed = new URL(page.url());
      if (landed.pathname !== new URL(path, origin).pathname) problems.push(`${where}: ended on ${landed.pathname}`);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (overflow > 0) problems.push(`${where}: content ${overflow}px wider than the window`);
      const name = `${path.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") || "home"}-${width}-${theme}.png`;
      // Hiding the caret would write a style on every field, and a page still
      // hydrating would report it as a mismatch.
      await page.screenshot({ path: join(shots, name), fullPage: true, caret: "initial" });
    }
    for (const error of errors) problems.push(`${path} ${theme}: ${error}`);
    await page.close();
  }
  return problems;
}
