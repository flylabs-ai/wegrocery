// Loaded before Next, including in its worker threads. Keep a record even when callers catch errors.
import net from "node:net";
import dns from "node:dns";
import dgram from "node:dgram";
import { syncBuiltinESMExports } from "node:module";
import { appendFileSync } from "node:fs";
function deny() {
  appendFileSync(process.env.H0_LOG, "blocked\n");
  throw new Error("H0 blocked non-local network access");
}
function check(host) {
  if (!["127.0.0.1", "::1"].includes(host)) deny();
}
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const first = Array.isArray(args[0]) ? args[0] : args;
  check(typeof first[0] === "object" ? first[0].host : first[1]);
  return connect.apply(this, args);
};
for (const api of [dns, dns.promises]) {
  const lookup = api.lookup;
  api.lookup = (host, ...args) => { check(host); return lookup.call(api, host, ...args); };
  for (const key of Object.keys(api)) if (/^(resolve|reverse)/.test(key)) api[key] = deny;
}
dgram.createSocket = deny;
syncBuiltinESMExports();

const fetchLocal = globalThis.fetch;
globalThis.fetch = async (input, options) => {
  const url = new URL(input.url ?? input);
  // Next dev asks npm for release metadata at startup. Supply the installed version offline.
  if (url.href === "https://registry.npmjs.org/-/package/next/dist-tags") {
    return Response.json({ latest: process.env.H0_NEXT, canary: process.env.H0_NEXT });
  }
  // Dev-server upgrade checks cannot query npm. Report unavailable, never a clean audit.
  if (url.href === "https://registry.npmjs.org/-/npm/v1/security/advisories/bulk") {
    return new Response(null, { status: 503 });
  }
  check(url.hostname);
  return fetchLocal(input, options);
};
