import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../env";
import { readJson } from "../http/input";
export interface Preferences {
  theme: "light" | "dark" | "system";
  palette: "neutral" | "rose" | "sage";
}
export const preferencesRoutes = new Hono<AppEnv>();
const patch = z
  .object({
    theme: z.enum(["light", "dark", "system"]).optional(),
    palette: z.enum(["neutral", "rose", "sage"]).optional(),
  })
  .strict()
  .refine((x) => x.theme !== undefined || x.palette !== undefined);
preferencesRoutes.patch("/v1/me/preferences", async (c) => {
  const input = patch.parse(await readJson(c.req.raw));
  const result = await c.env.DB.prepare(
    `INSERT INTO user_preferences(user_id,theme,palette) VALUES (?,COALESCE(?,'system'),COALESCE(?,'neutral')) ON CONFLICT(user_id) DO UPDATE SET theme=COALESCE(?,theme),palette=COALESCE(?,palette) RETURNING theme,palette`,
  )
    .bind(
      c.get("actor").userId,
      input.theme ?? null,
      input.palette ?? null,
      input.theme ?? null,
      input.palette ?? null,
    )
    .first<Preferences>();
  return c.json(result);
});
