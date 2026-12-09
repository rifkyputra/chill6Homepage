// Local full-stack Lounge backend for browser testing: the bundled Worker in workerd (Miniflare)
// with all D1 migrations, private R2 and the IslandRoom Durable Object. State persists in a fresh
// temporary directory for the life of this process. Loopback only; never a deployment.
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runtime } from "../tests/helpers/runtime.ts";

const host = "127.0.0.1",
  port = 8787;
const allowed = process.env.ALLOWED_ORIGIN ?? "http://localhost:3017";
if (new URL(allowed).origin !== allowed)
  throw new Error(`ALLOWED_ORIGIN must be an exact origin, e.g. http://localhost:3017 (got ${allowed})`);
const state = await mkdtemp(join(tmpdir(), "chill6-lounge-dev-"));
const r = await runtime({
  host,
  port,
  origin: allowed,
  // Browsers on http://localhost:* share the "localhost" site with this API, so the Lax session
  // cookie travels with fetch and the WebSocket upgrade. 127.0.0.1 would be a different site.
  authUrl: `http://localhost:${port}`,
  persistRoot: state,
});
const base = await r.mf.ready;
if (!["127.0.0.1", "localhost", "[::1]"].includes(base.hostname)) {
  await r.close();
  throw new Error("lounge-dev must listen on a loopback address only");
}
console.log(
  [
    `Lounge API (workerd) listening on ${base.origin}; browsers use http://localhost:${port}`,
    `Allowed browser origin: ${allowed}`,
    `State (D1, R2, Durable Objects): ${state}`,
    `Web: VITE_JOURNAL_API_URL=http://localhost:${port} with Vite on ${allowed}`,
    "Ctrl+C stops it; the next start begins with empty storage.",
  ].join("\n"),
);
let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  await r.close();
  process.exit(0);
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
