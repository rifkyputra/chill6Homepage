import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../env";
import { readJson } from "../http/input";
import { deleteMedia, readMedia, reserveMedia, uploadMedia } from "./service";

export const mediaRoutes = new Hono<AppEnv>();
const idSchema = z.uuid();
const emptyReservation = z.object({}).strict();

mediaRoutes.post("/v1/entries/:id/media", async (c) => {
  const id = idSchema.parse(c.req.param("id"));
  const body = await readJson(c.req.raw, true);
  if (body !== undefined) emptyReservation.parse(body);
  const reserved = await reserveMedia(
    { db: c.env.DB, actor: c.get("actor"), now: Date.now() },
    id,
  );
  return c.json(reserved, 201);
});
mediaRoutes.put("/v1/media/:id/content", async (c) => {
  const id = idSchema.parse(c.req.param("id"));
  return c.json(
    await uploadMedia(
      { db: c.env.DB, actor: c.get("actor"), now: Date.now() },
      id,
      c.req.raw,
      c.env.MEDIA,
    ),
  );
});
mediaRoutes.on(["GET", "HEAD"], "/v1/media/:id/content", async (c) => {
  const id = idSchema.parse(c.req.param("id"));
  return readMedia(
    { db: c.env.DB, actor: c.get("actor"), now: Date.now() },
    id,
    c.req.raw,
    c.env.MEDIA,
  );
});
mediaRoutes.delete("/v1/media/:id", async (c) => {
  const id = idSchema.parse(c.req.param("id"));
  await deleteMedia(
    { db: c.env.DB, actor: c.get("actor"), now: Date.now() },
    id,
  );
  return c.body(null, 204);
});
