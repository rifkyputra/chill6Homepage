import { Hono } from "hono";
import { ZodError } from "zod";
import type { AppEnv, Env } from "./env";
import { AppError } from "./http/errors";
import { handleAuth, requireActor } from "./identity/auth";
import { preferencesRoutes, type Preferences } from "./preferences/routes";
import { consumeLimit } from "./http/limits";
import { journalRoutes } from "./journals/routes";
import { entryRoutes } from "./entries/routes";
import { mediaRoutes } from "./media/routes";
import { cleanupMedia } from "./media/cleanup";
import { loungeRoutes } from "./lounge/routes";
import { momentRoutes } from "./moments/routes";
import { deliverMomentPush, sendWebPush } from "./moments/deliver";
import { cleanupMoments } from "./moments/cleanup";
import type { MomentPushMessage } from "./moments/types";

export { IslandRoom } from "./lounge/room";

const app = new Hono<AppEnv>();
app.use("*", async (c, next) => {
  c.set("requestId", crypto.randomUUID());
  const origin = c.req.header("Origin");
  try {
    if (c.req.method === "OPTIONS") {
      c.res = c.body(null, 204);
    } else {
      if (
        !["GET", "HEAD"].includes(c.req.method) &&
        origin !== c.env.ALLOWED_ORIGIN
      )
        throw new AppError("FORBIDDEN", 403, "Origin tidak diizinkan.");
      await next();
    }
  } finally {
    // Apply after handlers too: Better Auth and media return their own Responses.
    c.header("Cache-Control", "private, no-store");
    c.header("X-Robots-Tag", "noindex, nofollow");
    c.header("X-Content-Type-Options", "nosniff");
    c.header("Referrer-Policy", "no-referrer");
    c.header("Vary", "Origin");
    if (origin === c.env.ALLOWED_ORIGIN) {
      c.header("Access-Control-Allow-Origin", origin);
      c.header("Access-Control-Allow-Credentials", "true");
      c.header(
        "Access-Control-Allow-Methods",
        "GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS",
      );
      c.header("Access-Control-Allow-Headers", "Content-Type, If-Match");
      c.header("Access-Control-Expose-Headers", "ETag");
    }
  }
});
app.onError((error, c) => {
  if (error instanceof AppError)
    return c.json(
      {
        error: {
          code: error.code,
          message: error.message,
          requestId: c.get("requestId"),
        },
      },
      error.status,
    );
  if (error instanceof ZodError || error instanceof SyntaxError)
    return c.json(
      {
        error: {
          code: "INVALID_INPUT",
          message: "Input tidak valid.",
          requestId: c.get("requestId"),
        },
      },
      400,
    );
  console.error(
    JSON.stringify({ requestId: c.get("requestId"), code: "INTERNAL_ERROR" }),
  );
  return c.json(
    {
      error: {
        code: "INTERNAL_ERROR",
        message: "Terjadi kesalahan.",
        requestId: c.get("requestId"),
      },
    },
    500,
  );
});
app.get("/health", (c) => c.json({ status: "ok" }));
app.on(["GET", "POST"], "/api/auth/*", (c) => handleAuth(c.req.raw, c.env));
app.use("/v1/*", async (c, next) => {
  const actor = await requireActor(c.req.raw, c.env);
  c.set("actor", actor);
  if (
    !["GET", "HEAD"].includes(c.req.method) &&
    !/^\/v1\/journals\/[^/]+\/entries\/(?:search|calendar)$/.test(c.req.path)
  ) {
    const now = Date.now();
    await consumeLimit(c.env.DB, `${actor.userId}:write`, 60, 60000, now);
    if (
      c.req.method === "POST" &&
      /^\/v1\/journals\/[^/]+\/invites$/.test(c.req.path)
    )
      await consumeLimit(c.env.DB, `${actor.userId}:invite`, 10, 3600000, now);
    if (
      c.req.method === "POST" &&
      /^\/v1\/entries\/[^/]+\/media$/.test(c.req.path)
    )
      await consumeLimit(c.env.DB, `${actor.userId}:media`, 20, 3600000, now);
  }
  await next();
});
app.get("/v1/me", async (c) => {
  const user = await c.env.DB.prepare(
    "SELECT id,name,username FROM user WHERE id=?",
  )
    .bind(c.get("actor").userId)
    .first();
  const preferences = await c.env.DB.prepare(
    "SELECT theme,palette FROM user_preferences WHERE user_id=?",
  )
    .bind(c.get("actor").userId)
    .first<Preferences>();
  return c.json({
    user,
    preferences: preferences ?? { theme: "system", palette: "neutral" },
  });
});
app.route("/", preferencesRoutes);
app.route("/", journalRoutes);
app.route("/", entryRoutes);
app.route("/", mediaRoutes);
app.route("/", loungeRoutes);
app.route("/", momentRoutes);
app.notFound((c) =>
  c.json(
    {
      error: {
        code: "NOT_FOUND",
        message: "Tidak ditemukan.",
        requestId: c.get("requestId"),
      },
    },
    404,
  ),
);
export default {
  fetch: app.fetch,
  async queue(batch: MessageBatch<MomentPushMessage>, env) {
    for (const message of batch.messages) {
      try {
        await deliverMomentPush(env, message.body, {
          send: (request) => sendWebPush(env, request),
        }, Date.now());
        message.ack();
      } catch {
        // Transport errors may contain private URLs; retry without logging them.
        message.retry();
      }
    }
  },
  async scheduled(_event, env) {
    const now = Date.now();
    await cleanupMedia(env, now);
    await cleanupMoments(env, now);
    await env.DB.batch([
      env.DB.prepare(
        "DELETE FROM request_limits WHERE key IN (SELECT key FROM request_limits WHERE expires_at<? ORDER BY expires_at LIMIT 100)",
      ).bind(now),
      env.DB.prepare(
        "DELETE FROM rateLimit WHERE id IN (SELECT id FROM rateLimit WHERE lastRequest<? ORDER BY lastRequest LIMIT 100)",
      ).bind(now - 3600000),
    ]);
  },
} satisfies ExportedHandler<Env, MomentPushMessage>;
