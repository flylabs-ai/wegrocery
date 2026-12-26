/* eslint-disable @typescript-eslint/no-require-imports -- loaded with --require, before any module */
// Loaded before Next in every process and worker of the verify app
// (NODE_OPTIONS): the Neon driver's HTTP calls go to the local database
// bridge, anything else outside this machine is refused and written down.
const net = require("node:net");
const { appendFileSync } = require("node:fs");

const LOCAL = new Set(["localhost", "127.0.0.1", "::1"]);
// Google Fonts, public files the layout needs and `next dev` downloads.
const FONTS = new Set(["fonts.googleapis.com", "fonts.gstatic.com"]);

function refuse(host) {
  appendFileSync(process.env.VERIFY_BLOCKED_LOG, `${host}\n`);
  throw new Error(`verify: refused a call to ${host}`);
}

const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const first = Array.isArray(args[0]) ? args[0][0] : args[0];
  const host = typeof first === "object" && first !== null ? (first.path ? null : first.host) : args[1];
  if (typeof host === "string" && !LOCAL.has(host) && !FONTS.has(host)) refuse(host);
  return connect.apply(this, args);
};

const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(input.url ?? input);
  if (url.hostname === "api.verify.invalid") {
    const headers = new Headers(init.headers);
    headers.set("x-verify-key", process.env.VERIFY_KEY);
    return realFetch(process.env.VERIFY_BRIDGE, { ...init, headers });
  }
  // `next dev` asks npm for its own latest version: not the app's traffic.
  if (url.hostname === "registry.npmjs.org") return new Response(null, { status: 503 });
  if (!LOCAL.has(url.hostname) && !FONTS.has(url.hostname)) refuse(url.hostname);
  return realFetch(input, init);
};
