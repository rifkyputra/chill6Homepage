import { Hono, type Context } from "hono";
import type { AppEnv, RequestContext } from "../env";
import { invalid, revision } from "../http/errors";
import { readJson } from "../http/input";
import {
  calendarSchema,
  createEntrySchema,
  editableEntrySchema,
  idSchema,
  searchSchema,
  timelineUrlSchema,
} from "./contracts";
import {
  calendarEntries,
  createEntry,
  deleteEntry,
  getEntry,
  listEntries,
  publishEntry,
  replaceEntry,
  searchEntries,
} from "./service";

export const entryRoutes = new Hono<AppEnv>();
function context(c: Context<AppEnv>): RequestContext {
  return { db: c.env.DB, actor: c.get("actor"), now: Date.now() };
}
function resourceId(value: string): string {
  const parsed = idSchema.safeParse(value);
  if (!parsed.success) invalid("ID tidak valid.");
  return parsed.data;
}

entryRoutes.get("/v1/journals/:id/entries", async (c) => {
  const parsed = timelineUrlSchema.safeParse(c.req.query());
  if (!parsed.success) invalid();
  return c.json(
    await listEntries(context(c), resourceId(c.req.param("id")), parsed.data),
  );
});

entryRoutes.post("/v1/journals/:id/entries/search", async (c) => {
  const parsed = searchSchema.safeParse(await readJson(c.req.raw));
  if (!parsed.success) invalid();
  return c.json(
    await searchEntries(context(c), resourceId(c.req.param("id")), parsed.data),
  );
});

entryRoutes.post("/v1/journals/:id/entries/calendar", async (c) => {
  const parsed = calendarSchema.safeParse(await readJson(c.req.raw));
  if (!parsed.success) invalid();
  return c.json(await calendarEntries(context(c), resourceId(c.req.param("id")), parsed.data));
});

entryRoutes.post("/v1/journals/:id/entries", async (c) => {
  const parsed = createEntrySchema.safeParse(await readJson(c.req.raw));
  if (!parsed.success) invalid();
  const result = await createEntry(
    context(c),
    resourceId(c.req.param("id")),
    parsed.data,
  );
  c.header("ETag", `"${result.entry.revision}"`);
  return c.json(result.entry, result.created ? 201 : 200);
});

entryRoutes.get("/v1/entries/:id", async (c) => {
  const entry = await getEntry(context(c), resourceId(c.req.param("id")));
  c.header("ETag", `"${entry.revision}"`);
  return c.json(entry);
});

entryRoutes.put("/v1/entries/:id", async (c) => {
  const expected = revision(c.req.header("If-Match"));
  const parsed = editableEntrySchema.safeParse(await readJson(c.req.raw));
  if (!parsed.success) invalid();
  const entry = await replaceEntry(
    context(c),
    resourceId(c.req.param("id")),
    parsed.data,
    expected,
  );
  c.header("ETag", `"${entry.revision}"`);
  return c.json(entry);
});

entryRoutes.post("/v1/entries/:id/publish", async (c) => {
  const expected = revision(c.req.header("If-Match"));
  // Publish has no editable fields; unknown JSON keys cannot alter the saved draft.
  const body = await readJson(c.req.raw, true);
  if (
    body !== undefined &&
    (body === null ||
      typeof body !== "object" ||
      Array.isArray(body) ||
      Object.keys(body).length !== 0)
  )
    invalid();
  const entry = await publishEntry(
    context(c),
    resourceId(c.req.param("id")),
    expected,
  );
  c.header("ETag", `"${entry.revision}"`);
  return c.json(entry);
});

entryRoutes.delete("/v1/entries/:id", async (c) => {
  await deleteEntry(
    context(c),
    resourceId(c.req.param("id")),
    revision(c.req.header("If-Match")),
  );
  return c.body(null, 204);
});
