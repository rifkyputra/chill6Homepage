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
        updatedAt: ctx.now,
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
