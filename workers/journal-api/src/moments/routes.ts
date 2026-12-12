import { Hono, type Context } from "hono";
import { z } from "zod";
import type { AppEnv, RequestContext } from "../env";
import { invalid } from "../http/errors";
import { readJson } from "../http/input";
import * as service from "./service";
import * as media from "./media";
import { publishMomentPush } from "./publish";

export const momentRoutes = new Hono<AppEnv>();
const saveSchema = z.object({
  text: z.string().nullable().optional(),
  mediaId: z.uuid().nullable().optional(),
}).strict();
const idSchema = z.uuid();
const emptyReservation = z.object({}).strict();

function context(c: Context<AppEnv>): RequestContext {
  return { db: c.env.DB, actor: c.get("actor"), now: Date.now() };
}


momentRoutes.post("/v1/moments/media", async (c) => {
  const body = await readJson(c.req.raw, true);
  if (body !== undefined) emptyReservation.parse(body);
  return c.json(await media.reservePhoto(context(c)), 201);
});
momentRoutes.put("/v1/moments/media/:id/content", async (c) => {
  const id = idSchema.parse(c.req.param("id"));
  return c.json(await media.uploadPhoto(context(c), id, c.req.raw, c.env.MEDIA));
});
momentRoutes.on(["GET", "HEAD"], "/v1/moments/media/:id/content", async (c) => {
  const id = idSchema.parse(c.req.param("id"));
  return media.readPhoto(context(c), id, c.req.raw, c.env.MEDIA);
});
momentRoutes.put("/v1/moments/today", async (c) => {
  const parsed = saveSchema.safeParse(await readJson(c.req.raw));
  if (!parsed.success) invalid();
  const ctx = context(c);
  const result = await service.saveToday(ctx, {
    text: parsed.data.text ?? null,
    mediaId: parsed.data.mediaId ?? null,
  });
  if (result.changed) {
    try {
      await publishMomentPush(c.env, {
        v: 1,
        momentId: result.moment.id,
        ownerId: ctx.actor.userId,
        kind: result.created ? "created" : "replaced",
        updatedAt: result.updatedAt,
      });
    } catch {
      console.error(JSON.stringify({ code: "MOMENT_PUSH_FAILED", requestId: c.get("requestId") }));
    }
  }
  return c.json(result.moment, result.created ? 201 : 200);
});
momentRoutes.get("/v1/moments", async (c) =>
  c.json({ items: await service.listOwn(context(c)) }),
);
momentRoutes.get("/v1/lounge/islands/:owner/moments", async (c) =>
  c.json({ items: await service.listIsland(context(c), c.req.param("owner")) }),
);
momentRoutes.delete("/v1/moments/:id", async (c) => {
  const parsed = idSchema.safeParse(c.req.param("id"));
  if (!parsed.success) invalid();
  await service.deleteMoment(context(c), parsed.data);
  return c.body(null, 204);
});

const endpointSchema = z.url({ protocol: /^https$/ }).max(4096);
const subscriptionSchema = z.object({
  endpoint: endpointSchema,
  p256dh: z.string().min(1).max(256),
  auth: z.string().min(1).max(256),
}).strict();

momentRoutes.get("/v1/push/key", (c) => {
  if (!c.env.VAPID_PUBLIC_KEY) throw new Error("Push is not configured");
  return c.json({ publicKey: c.env.VAPID_PUBLIC_KEY });
});
momentRoutes.put("/v1/push/subscriptions", async (c) => {
  const input = subscriptionSchema.parse(await readJson(c.req.raw));
  const userId = c.get("actor").userId;
  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO push_subscriptions(endpoint,user_id,p256dh,auth,created_at) VALUES (?,?,?,?,?)
       ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id,p256dh=excluded.p256dh,auth=excluded.auth,
       created_at=CASE WHEN push_subscriptions.user_id=excluded.user_id THEN push_subscriptions.created_at ELSE excluded.created_at END`,
    ).bind(input.endpoint, userId, input.p256dh, input.auth, Date.now()),
    c.env.DB.prepare(
      `DELETE FROM push_subscriptions WHERE user_id=? AND endpoint NOT IN
       (SELECT endpoint FROM push_subscriptions WHERE user_id=? ORDER BY created_at DESC,rowid DESC LIMIT 5)`,
    ).bind(userId, userId),
  ]);
  return c.body(null, 204);
});
momentRoutes.delete("/v1/push/subscriptions", async (c) => {
  const input = z.object({ endpoint: endpointSchema }).strict().parse(await readJson(c.req.raw));
  await c.env.DB.prepare("DELETE FROM push_subscriptions WHERE endpoint=? AND user_id=?")
    .bind(input.endpoint, c.get("actor").userId).run();
  return c.body(null, 204);
});
