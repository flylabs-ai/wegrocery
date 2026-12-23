import { fork, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";
import { dsn } from "./postgres.mjs";
import { assertClean, guardPage, violations } from "./isolation.mjs";

export function providers() {
  return Object.fromEntries(["email", "auth", "payment", "push"].map(key => {
    const received = [];
    async function send(value, { fail = false, copies = 1, delayMs = 0 } = {}) {
      if (delayMs) await delay(delayMs);
      if (fail) throw new Error("Synthetic provider failure");
      for (let i = 0; i < copies; i++) received.push(value);
    }
    return [key, { send, received }];
  }));
}

function adapter(db, log) {
  return async (url, init) => {
    let connection;
    try { connection = new URL(init.headers?.["Neon-Connection-String"]); }
    catch { log.push("database"); throw new Error("Missing or invalid Neon destination"); }
    connection.searchParams.delete("application_name");
    if (url !== "https://api.h0.invalid/sql" || connection.href !== dsn) {
      log.push("database");
      throw new Error("Unknown Neon destination");
    }
    try { return Response.json(await db(JSON.parse(init.body))); }
    catch (error) { return Response.json({ message: "Local database error", code: error.code }, { status: 400 }); }
  };
}

async function probes(browser, origin, db, cwd) {
  const rejected = [];
  await adapter(db, rejected)("https://api.h0.invalid/sql", {
    headers: { "Neon-Connection-String": dsn.replace("db.h0.invalid", "remote.invalid") },
  }).catch(() => {});
  assert.deepEqual(rejected, ["database"]);
  const page = await guardPage(browser, origin, rejected);
  await page.goto(origin + "/api/me");
  await page.evaluate(() => fetch("https://remote.invalid/test").catch(() => {}));
  await page.evaluate(() => new Promise((resolve, reject) => {
    setTimeout(() => reject(new Error("worker probe timed out")), 5000);
    const script = 'fetch("https://remote.invalid/worker").catch(() => postMessage("blocked"))';
    const worker = new Worker(URL.createObjectURL(new Blob([script], { type: "text/javascript" })));
    worker.onmessage = () => { worker.terminate(); resolve(); };
  }));
  assert.deepEqual(rejected, ["database", "browser", "browser"]);
  // A blocked top-level redirect can navigate Chromium to its own error page. Test it last.
  await page.goto(origin + "/api/redirect").catch(() => {});
  assert.deepEqual(rejected, ["database", "browser", "browser", "browser"]);
  assert.throws(() => assertClean(rejected));
  const file = join(cwd, "negative.log");
  const result = spawnSync(process.execPath, ["--require", resolve("test/h0/guard.mjs"), "-e", `
    const code = 'fetch("https://remote.invalid/test").catch(() => {})';
    new (require("node:worker_threads").Worker)(code, { eval: true });
    fetch("https://remote.invalid/test").catch(() => {});
  `], { env: { H0_LOG: file } });
  assert.equal(result.status, 0);
  assert.equal(readFileSync(file, "utf8"), "blocked\nblocked\n");
  assert.throws(() => assertClean(readFileSync(file, "utf8").trim().split("\n")));
}

export async function fixture(t, db) {
  const cwd = mkdtempSync("/tmp/h0-next-");
  const log = join(cwd, "connections.log");
  writeFileSync(log, "");
  const mail = new Map();
  const fake = providers();
  const transport = adapter(db, violations);
  const key = randomUUID();
  const bridge = createServer(async (req, res) => {
    if (req.method !== "POST" || req.headers.authorization !== key) return res.writeHead(403).end();
    let text = "";
    for await (const chunk of req) text += chunk;
    const body = JSON.parse(text);
    if (req.url === "/sql") {
      const result = await transport(body.url, body.init).catch(() => new Response(null, { status: 403 }));
      res.writeHead(result.status, { "content-type": "application/json" }).end(await result.text());
    } else if (req.url === "/mail") {
      await fake.email.send(body);
      const token = body.text.match(/[?&]token=([^&\s]+)/)?.[1];
      if (token) mail.set(body.to, decodeURIComponent(token));
      res.end();
    } else res.writeHead(404).end();
  });
  let child;
  t.after(async () => {
    if (child && child.exitCode === null && !child.signalCode) {
      const done = once(child, "exit");
      child.kill("SIGKILL");
      await done;
    }
    bridge.closeAllConnections();
    bridge.close();
    const attempts = readFileSync(log, "utf8");
    rmSync(cwd, { recursive: true, force: true });
    if (attempts) violations.push("server");
  });
  bridge.listen(0, "127.0.0.1");
  await once(bridge, "listening");
  for (const path of ["lib", "auth.ts", "tsconfig.json", "app/api/auth", "package.json"])
    cpSync(path, join(cwd, path), { recursive: true });
  symlinkSync(resolve("node_modules"), join(cwd, "node_modules"));
  cpSync("test/h0/server.mjs", join(cwd,"server.mjs"));
  mkdirSync(join(cwd, "app/api/me"), { recursive: true });
  cpSync("test/h0/me.js", join(cwd, "app/api/me/route.js"));
  mkdirSync(join(cwd, "app/api/redirect"));
  writeFileSync(join(cwd, "app/api/redirect/route.js"), 'export function GET(){return Response.redirect("https://remote.invalid/test")}');
  writeFileSync(join(cwd, "lib/h0.js"), `
    export const post = (path, body) => fetch(process.env.H0_BRIDGE + path, {
      method: "POST", headers: { authorization: process.env.H0_KEY }, body: JSON.stringify(body), cache: "no-store"
    });`);
  appendFileSync(join(cwd, "lib/db/client.ts"), `
    import { neonConfig } from "@neondatabase/serverless";
    import { post } from "../h0";
    neonConfig.fetchFunction = (url, init) => post("/sql", { url, init });`);
  writeFileSync(join(cwd, "lib/email/resend.ts"), `
    import { post } from "../h0";
    export async function sendMail(message) { await post("/mail", message); return {}; }`);
  child = fork(join(cwd,"server.mjs"), [], {
    cwd, execArgv: ["--require", resolve("test/h0/guard.mjs")],
    env: { PATH: process.env.PATH, HOME: cwd, NODE_ENV: "development", NEXT_TELEMETRY_DISABLED: "1",
      // Pin the dev-server registry to the exact offline stub in guard.mjs.
      npm_config_registry: "https://registry.npmjs.org/",
      H0_NEXT: JSON.parse(readFileSync("node_modules/next/package.json")).version, H0_LOG: log, AUTH_SECRET: randomUUID(), DATABASE_URL: dsn,
      H0_KEY: key, H0_BRIDGE: "http://127.0.0.1:" + bridge.address().port },
    silent: true,
  });
  child.stdout.resume();
  child.stderr.resume();
  const [ready] = await Promise.race([
    once(child, "message", { signal: AbortSignal.timeout(60000) }),
    once(child, "exit").then(() => { throw new Error("Next stopped before startup"); }),
  ]);
  return { origin: ready.origin, mail, transport, dsn,
    blockedProbes: page => probes(page.context().browser(), ready.origin, db, cwd) };
}
