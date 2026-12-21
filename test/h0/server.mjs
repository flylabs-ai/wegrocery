// Runs inside a disposable tree. No routes or test hooks are added to the shipped app.
import { createServer } from "node:http";
import next from "next";

process.once("disconnect", () => process.exit(1));
const server = createServer();
server.listen(0, "127.0.0.1", async () => {
  const port = server.address().port;
  const origin = "http://127.0.0.1:" + port;
  process.env.APP_BASE_URL = origin;
  const app = next({ dev: true, webpack: true, hostname: "127.0.0.1", port, dir: process.cwd() });
  await app.prepare();
  server.on("request", app.getRequestHandler());
  process.send({ origin });
});
