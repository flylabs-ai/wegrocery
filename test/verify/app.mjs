// The real app on this machine, with a throwaway Postgres and the demo's
// invented data: what an agent uses to check a change before it opens a PR
// (the `verify` skill, .claude/skills/verify). No env file, no Neon, no
// secret; any call to a host that is not this machine is refused and listed
// at the end.
//
//   npm run verify                       default member and admin pages
//   npm run verify -- /ordine /admin     those pages (/admin* as the admin)
//   npm run verify -- --as=admin /       every page as the admin
//   npm run verify -- --run "node x.mjs" your own script, on this app
//   npm run verify -- --serve            keep it open until Ctrl-C
import { execFileSync, spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { appendFileSync, chownSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createConnection } from "node:net";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import pg from "pg";
import { runMigrations } from "../../scripts/db-migrate.mjs";
import { readMigrations } from "../../scripts/db-migrate-lib.mjs";
import { appRoleStatements } from "../../scripts/db-role-lib.mjs";
import { checkPages, chromiumPath } from "./pages.mjs";

// Better Auth trusts only this origin under `next dev` (lib/auth/kit/hosts.ts).
const PORT = 3000;
const ORIGIN = `http://localhost:${PORT}`;
const DEFAULT_PAGES = ["/", "/ordine", "/storico", "/profilo", "/admin", "/admin?tab=cassa"];
const dsn = (role) => `postgresql://${role}:synthetic@db.verify.invalid/verify`;

const args = process.argv.slice(2);
const cleanups = [];
let stopping;
function stop() {
  stopping ??= (async () => {
    for (const cleanup of cleanups.reverse()) await Promise.resolve().then(cleanup).catch((error) => console.error(error));
  })();
  return stopping;
}
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => stop().then(() => process.exit(130)));

function portInUse() {
  return new Promise((done) => {
    const socket = createConnection({ port: PORT, host: "localhost" });
    socket.once("connect", () => { socket.destroy(); done(true); });
    socket.once("error", () => done(false));
  });
}

function pgBinDir() {
  return [
    "/opt/homebrew/opt/postgresql@17/bin", "/usr/local/opt/postgresql@17/bin", ...process.env.PATH.split(":"),
    ...["18", "17", "16"].map((version) => `/usr/lib/postgresql/${version}/bin`),
  ].find((dir) => existsSync(join(dir, "initdb")));
}

// Postgres refuses to run as root, which is who an agent is in a cloud
// container: there the cluster belongs to the `postgres` system user.
function serverUser() {
  if (process.getuid() !== 0) return {};
  const id = (flag) => Number(execFileSync("id", [flag, "postgres"], { encoding: "utf8" }));
  return { uid: id("-u"), gid: id("-g") };
}

// Every variable the app knows, empty: Next never overwrites a variable that
// is already set, so nothing from a developer's .env.local gets in.
function blankEnv() {
  const names = readFileSync(".env.example", "utf8").matchAll(/^#?\s*([A-Z][A-Z0-9_]+)=/gm);
  return Object.fromEntries([...names].map(([, name]) => [name, ""]));
}

async function startPostgres(bin) {
  const dir = mkdtempSync("/tmp/wg-verify-pg-");
  const data = join(dir, "data");
  const user = serverUser();
  if (user.uid !== undefined) chownSync(dir, user.uid, user.gid);
  const run = (name, runArgs) => execFileSync(join(bin, name), runArgs, { ...user, env: { PATH: process.env.PATH, LC_ALL: "C", LANG: "C" }, stdio: "ignore" });
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  run("initdb", ["-D", data, "--auth=trust", "-U", "postgres", "-E", "UTF8", "--no-locale"]);
  run("pg_ctl", ["-D", data, "-l", join(dir, "log"), "-o", `-k ${dir} -c listen_addresses='' -c timezone=UTC`, "-w", "start"]);
  cleanups.push(() => run("pg_ctl", ["-D", data, "-m", "immediate", "-w", "stop"]));
  const config = { host: dir, database: "postgres", port: 5432, ssl: false };
  const owner = new pg.Client({ ...config, user: "postgres" });
  await owner.connect();
  try {
    await runMigrations(owner, readMigrations("drizzle"));
    for (const statement of appRoleStatements("app_rw", randomUUID(), "postgres")) await owner.query(statement);
  } finally {
    await owner.end();
  }
  return config;
}

// Neon's HTTP protocol on the local Postgres, as test/h0/postgres.mjs does:
// the app as app_rw, the demo seed as the owner.
async function startDatabase(bin, key) {
  const config = await startPostgres(bin);
  const pools = new Map(["app_rw", "postgres"].map((user) => [dsn(user), new pg.Pool({ ...config, user, max: 5 })]));
  cleanups.push(() => Promise.all([...pools.values()].map((pool) => pool.end())));
  const bridge = createServer(async (req, res) => {
    const answer = (status, body) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    if (req.headers["x-verify-key"] !== key) return answer(403, {});
    let text = "";
    for await (const chunk of req) text += chunk;
    const target = new URL(req.headers["neon-connection-string"]);
    target.search = "";
    const pool = pools.get(target.href);
    if (!pool) return answer(400, { message: "Unknown database role" });
    const payload = JSON.parse(text);
    const client = await pool.connect();
    try {
      await client.query("begin");
      const results = [];
      for (const { query, params } of payload.queries ?? [payload]) {
        const { rows, fields, rowCount, command } = await client.query({
          text: query, values: params, rowMode: "array", types: { getTypeParser: () => (value) => value },
        });
        results.push({ rows, fields, rowCount, command });
      }
      await client.query("commit");
      answer(200, payload.queries ? { results } : results[0]);
    } catch (error) {
      await client.query("rollback").catch(() => {});
      const { message, code, detail, constraint, table, column, severity } = error;
      answer(400, { message, code, detail, constraint, table, column, severity });
    } finally {
      client.release();
    }
  });
  await new Promise((done) => bridge.listen(0, "127.0.0.1", done));
  cleanups.push(() => { bridge.closeAllConnections(); bridge.close(); });
  return `http://127.0.0.1:${bridge.address().port}/sql`;
}

async function startApp(dir, bin) {
  const key = randomUUID();
  const blocked = join(dir, "blocked.log");
  const log = join(dir, "server.log");
  writeFileSync(blocked, "");
  writeFileSync(log, "");
  const env = {
    PATH: process.env.PATH, HOME: process.env.HOME, NODE_ENV: "development", NEXT_TELEMETRY_DISABLED: "1",
    ...blankEnv(),
    DATABASE_URL: dsn("app_rw"), AUTH_SECRET: randomBytes(32).toString("hex"), APP_BASE_URL: ORIGIN,
    DEMO_MODE: "true", DEMO_LOCALE: "it", NEXT_PUBLIC_BRAND_JSON: JSON.stringify({ locale: "it" }),
    VERIFY_BRIDGE: await startDatabase(bin, key), VERIFY_KEY: key, VERIFY_BLOCKED_LOG: blocked,
    NODE_OPTIONS: `--require "${resolve("test/verify/network.cjs")}"`,
  };
  // Not execFileSync: the seed talks to the bridge, which runs in this process.
  const seed = spawn(process.execPath, ["node_modules/tsx/dist/cli.mjs", "scripts/seed-demo.ts"], {
    env: { ...env, DATABASE_URL: dsn("postgres") }, stdio: ["ignore", "pipe", "pipe"],
  });
  for (const stream of [seed.stdout, seed.stderr]) stream.on("data", (chunk) => appendFileSync(log, chunk));
  const seeded = await new Promise((done) => seed.once("exit", done));
  if (seeded !== 0) throw new Error(`The demo seed failed:\n${readFileSync(log, "utf8").slice(-3000)}`);

  const child = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "--port", String(PORT)], {
    env, stdio: ["ignore", "pipe", "pipe"], detached: true,
  });
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => appendFileSync(log, chunk));
  cleanups.push(async () => {
    if (child.exitCode !== null) return;
    const gone = new Promise((done) => child.once("exit", done));
    process.kill(-child.pid, "SIGTERM");
    await Promise.race([gone, delay(5000).then(() => process.kill(-child.pid, "SIGKILL"))]).catch(() => {});
  });
  const deadline = Date.now() + 120_000;
  while (true) {
    if (child.exitCode !== null || Date.now() > deadline) throw new Error(`The app did not start:\n${readFileSync(log, "utf8").slice(-3000)}`);
    if (await fetch(`${ORIGIN}/login`).then((res) => res.ok, () => false)) break;
    await delay(300);
  }
  return { blocked, log };
}

function runCommand(command) {
  const child = spawn(command, {
    shell: true, stdio: "inherit",
    env: { ...process.env, UI_CHECK_URL: ORIGIN, ...(chromiumPath() ? { CHROMIUM_PATH: chromiumPath() } : {}) },
  });
  cleanups.push(() => { if (child.exitCode === null) child.kill(); });
  return new Promise((done) => child.once("exit", (code) => done(code ?? 1)));
}

async function main() {
  const bin = pgBinDir();
  if (!bin) throw new Error("Postgres binaries not found: put the folder that holds initdb and pg_ctl on PATH.");
  if (await portInUse()) throw new Error(`Port ${PORT} is busy. Stop the app that uses it: sign-in works only on ${ORIGIN}.`);
  const out = mkdtempSync("/tmp/wegrocery-verify-");
  const app = await startApp(out, bin);
  let code = 0;
  if (args.includes("--serve")) {
    console.log(`Open ${ORIGIN}/login and use a demo button. Ctrl-C stops everything.`);
    await new Promise(() => {});
  } else if (args[0] === "--run") {
    code = await runCommand(args.slice(1).join(" "));
  } else {
    const pages = args.filter((arg) => arg.startsWith("/"));
    const shots = join(out, "screenshots");
    mkdirSync(shots);
    const problems = await checkPages({
      origin: ORIGIN, shots,
      as: args.find((arg) => arg.startsWith("--as="))?.slice(5),
      pages: pages.length > 0 ? pages : DEFAULT_PAGES,
    });
    for (const problem of problems) console.log(`FAIL ${problem}`);
    console.log(`${problems.length === 0 ? "OK" : `${problems.length} problems`}. Screenshots to look at: ${shots}`);
    code = problems.length > 0 ? 1 : 0;
  }
  const refused = [...new Set(readFileSync(app.blocked, "utf8").split("\n").filter(Boolean))];
  if (refused.length > 0) console.log(`Refused outside calls (not verified here): ${refused.join(", ")}`);
  if (code !== 0) console.log(`Server log: ${app.log}`);
  // stop() goes backwards: at the front, this runs last, once nobody writes here.
  else if (args[0] === "--run") cleanups.unshift(() => rmSync(out, { recursive: true, force: true }));
  return code;
}

main().then(
  async (code) => { await stop(); process.exit(code); },
  async (error) => { console.error(error.message); await stop(); process.exit(2); },
);
