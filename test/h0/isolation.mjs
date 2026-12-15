import assert from "node:assert/strict";

export const violations = [];

export async function guardPage(browser, origin, log = violations) {
  const context = await browser.newContext({ serviceWorkers: "block" });
  const page = await context.newPage();
  const allowed = url => new URL(url).origin === origin;
  await context.routeWebSocket("**/*", socket => {
    if (allowed(socket.url().replace(/^ws:/, "http:"))) socket.connectToServer();
    else { log.push("websocket"); socket.close(); }
  });
  // Chromium interception also sees redirect hops, unlike page.route().
  const cdp = await context.newCDPSession(page);
  cdp.on("Fetch.requestPaused", ({ requestId, request }) => {
    if (allowed(request.url)) return cdp.send("Fetch.continueRequest", { requestId });
    log.push("browser");
    return cdp.send("Fetch.failRequest", { requestId, errorReason: "BlockedByClient" });
  });
  await cdp.send("Fetch.enable", { patterns: [{ urlPattern: "http*://*" }] });
  await context.route("**/*", route => {
    if (allowed(route.request().url())) return route.continue();
    log.push("browser");
    return route.abort();
  });
  return page;
}

export function assertClean(log) {
  assert.deepEqual(log, [], "H0 detected non-local network access");
}
