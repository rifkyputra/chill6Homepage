import { Hono, type Context } from "hono";
import { z } from "zod";
import type { AppEnv, RequestContext } from "../env";
import { AppError, invalid, notFound } from "../http/errors";
import { readJson } from "../http/input";
import { usernameSchema } from "../identity/username";
import * as service from "./service";
import { selectGuests, selectVisits } from "./store";

export const loungeRoutes = new Hono<AppEnv>();
const addGuestSchema = z.object({ username: usernameSchema }).strict();

function context(c: Context<AppEnv>): RequestContext {
  return { db: c.env.DB, actor: c.get("actor"), now: Date.now() };
}
function username(value: string, missing: () => never): string {
  const parsed = usernameSchema.safeParse(value);
  if (!parsed.success) missing();
  return parsed.data;
}

loungeRoutes.get("/v1/lounge/guests", async (c) =>
  c.json({ items: await selectGuests(context(c)) }),
);
loungeRoutes.post("/v1/lounge/guests", async (c) => {
  const parsed = addGuestSchema.safeParse(await readJson(c.req.raw));
  if (!parsed.success) invalid();
  const result = await service.addGuest(context(c), parsed.data.username);
  return c.json(result.guest, result.created ? 201 : 200);
});
loungeRoutes.delete("/v1/lounge/guests/:username", async (c) => {
  await service.removeGuest(
    context(c),
    username(c.req.param("username"), invalid),
    c.env.ISLAND_ROOM,
  );
  return c.body(null, 204);
});
loungeRoutes.get("/v1/lounge/visits", async (c) =>
  c.json({ items: await selectVisits(context(c)) }),
);
loungeRoutes.put("/v1/lounge/island", async (c) =>
  c.json(await service.uploadIsland(context(c), c.req.raw, c.env.MEDIA)),
);
loungeRoutes.get("/v1/lounge/islands/:owner", async (c) =>
  service.readIsland(
    context(c),
    username(c.req.param("owner"), notFound),
    c.env.MEDIA,
  ),
);
loungeRoutes.get("/v1/lounge/islands/:owner/room", async (c) => {
  // GET is exempt from the global Origin check; a cross-site page must never open a room (CSWSH).
  if (c.req.header("Origin") !== c.env.ALLOWED_ORIGIN)
    throw new AppError("FORBIDDEN", 403, "Origin tidak diizinkan.");
  if (c.req.header("Upgrade")?.toLowerCase() !== "websocket")
    throw new AppError("UPGRADE_REQUIRED", 426, "Gunakan koneksi WebSocket.");
  return service.openRoom(
    context(c),
    username(c.req.param("owner"), notFound),
    c.env.ISLAND_ROOM,
  );
});
