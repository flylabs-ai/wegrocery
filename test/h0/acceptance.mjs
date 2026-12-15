import test from "node:test";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { neon, neonConfig } from "@neondatabase/serverless";
import { chromium } from "playwright";
import { database } from "./postgres.mjs";
import { fixture, providers } from "./fixture.mjs";
import { assertClean, guardPage, violations } from "./isolation.mjs";

test("provider failures, delays, duplicates and out-of-order delivery", async () => {
  for (const service of ["email", "auth", "payment", "push"]) {
    const fake = providers()[service];
    await assert.rejects(fake.send("error", { fail: true }));
    await Promise.all([fake.send("slow", { delayMs: 40 }), fake.send("fast", { copies: 2 })]);
    assert.deepEqual(fake.received, ["fast", "fast", "slow"]);
  }
});

test("H0 from an empty cluster", { timeout: 240_000 }, async t => {
  const browser = await chromium.launch({ args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"] });
  t.after(() => browser.close());
  const db = await database(t);
  const h = await fixture(t, db);
  neonConfig.fetchFunction = h.transport;
  const sql = neon(h.dsn);
  await t.test("typed results, parameters, least privilege and atomic batches", async () => {
    const [row] = await sql.query("SELECT $1::int AS n, current_user AS role", ["42"]);
    assert.deepEqual(row, { n: 42, role: "app_rw" });
    assert.deepEqual(await sql.transaction([sql`SELECT 1 AS n`, sql`SELECT 2 AS n`], { arrayMode: true }), [[[1]], [[2]]]);
    await assert.rejects(sql.transaction([sql`UPDATE members SET active = false`, sql`SELECT 1/0`]), { code: "22012" });
    assert.deepEqual(await sql`SELECT count(*)::int AS n FROM members WHERE NOT active`, [{ n: 0 }]);
    await assert.rejects(sql`CREATE TABLE forbidden (n int)`, { code: "42501" });
  });
  t.after(() => assertClean(violations));
  const page = await guardPage(browser, h.origin);
  await page.goto(h.origin + "/api/me");
  const request = (path, body) => page.evaluate(async ([url, data]) => {
    const response = await fetch(url, data && { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data) });
    return { status: response.status, data: await response.json().catch(() => null) };
  }, [path, body]);
  assert.equal((await request("/api/me")).status, 401);
  for (const [id, role, access] of [
    ["member","utenti",null], ["active","attivi",null], ["owner","utenti",null],
    ["family","utenti",null], ["manager","attivi","referent"], ["admin","admin","admin"],
  ]) {
    await t.test("Better Auth session for " + id, async () => {
      await page.context().clearCookies();
      const email = id + "@example.com";
      const sent = await request("/api/auth/sign-in/magic-link", { email, callbackURL: "/api/me" });
      assert.equal(sent.status, 200);
      for (let i = 0; i < 100 && !h.mail.has(email); i++) await delay(50);
      assert.ok(h.mail.has(email), "synthetic email missing");
      const token = h.mail.get(email);
      const verify = "/api/auth/magic-link/verify?callbackURL=/api/me&token=" + encodeURIComponent(token);
      assert.equal((await request(verify)).status, 200);
      assert.deepEqual((await request("/api/me")).data, {
        person: id, account: id === "family" ? "owner" : id, role, access,
      });
      assert.equal((await request("/api/me?section=cassa")).status, id === "admin" ? 200 : 403);
      assert.equal((await request("/api/me?section=ciclo")).status, access ? 200 : 403);
      await page.context().clearCookies();
      await request(verify);
      assert.equal((await request("/api/me")).status, 401);
    });
  }
  assert.deepEqual(violations, []);
  await t.test("caught server, database, worker and browser attempts still fail the run", async () => {
    await h.blockedProbes(page);
  });
});
