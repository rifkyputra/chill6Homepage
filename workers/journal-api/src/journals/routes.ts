import { Hono, type Context } from "hono";
import type { z } from "zod";
import type { AppEnv, RequestContext } from "../env";
import { invalid, revision } from "../http/errors";
import { readJson } from "../http/input";
import {
  acceptInviteSchema,
  createInviteSchema,
  createJournalSchema,
  pageSchema,
  renameJournalSchema,
} from "./contracts";
import * as service from "./service";

function context(c: Context<AppEnv>): RequestContext {
  return { db: c.env.DB, actor: c.get("actor"), now: Date.now() };
}

function input<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) invalid();
  return parsed.data;
}

export const journalRoutes = new Hono<AppEnv>();

journalRoutes.get("/v1/journals", async (c) => {
  const page = input(pageSchema, c.req.query());
  return c.json(await service.listJournals(context(c), page));
});

journalRoutes.post("/v1/journals", async (c) => {
  const body = input(createJournalSchema, await readJson(c.req.raw));
  const result = await service.createJournal(context(c), body);
  c.header("ETag", `"${result.journal.revision}"`);
  return c.json(result.journal, result.created ? 201 : 200);
});

journalRoutes.get("/v1/journals/:id", async (c) => {
  const journal = await service.getJournal(context(c), c.req.param("id"));
  c.header("ETag", `"${journal.revision}"`);
  return c.json(journal);
});

journalRoutes.patch("/v1/journals/:id", async (c) => {
  const expected = revision(c.req.header("If-Match"));
  const body = input(renameJournalSchema, await readJson(c.req.raw));
  const journal = await service.renameJournal(
    context(c),
    c.req.param("id"),
    body.title,
    expected,
  );
  c.header("ETag", `"${journal.revision}"`);
  return c.json(journal);
});

journalRoutes.delete("/v1/journals/:id", async (c) => {
  await service.deleteJournal(
    context(c),
    c.req.param("id"),
    revision(c.req.header("If-Match")),
  );
  return c.body(null, 204);
});

journalRoutes.get("/v1/journals/:id/members", async (c) => {
  const page = input(pageSchema, c.req.query());
  return c.json(await service.listMembers(context(c), c.req.param("id"), page));
});

journalRoutes.delete("/v1/journals/:id/members/:userId", async (c) => {
  await service.removeMember(
    context(c),
    c.req.param("id"),
    c.req.param("userId"),
  );
  return c.body(null, 204);
});

journalRoutes.get("/v1/journals/:id/invites", async (c) => {
  const page = input(pageSchema, c.req.query());
  return c.json(await service.listInvites(context(c), c.req.param("id"), page));
});

journalRoutes.post("/v1/journals/:id/invites", async (c) => {
  const body = input(createInviteSchema, await readJson(c.req.raw));
  return c.json(
    await service.createInvite(context(c), c.req.param("id"), body.username),
    201,
  );
});

journalRoutes.delete("/v1/journals/:id/invites/:inviteId", async (c) => {
  await service.revokeInvite(
    context(c),
    c.req.param("id"),
    c.req.param("inviteId"),
  );
  return c.body(null, 204);
});

journalRoutes.post("/v1/invites/accept", async (c) => {
  const body = input(acceptInviteSchema, await readJson(c.req.raw));
  const journal = await service.acceptInvite(context(c), body.token);
  c.header("ETag", `"${journal.revision}"`);
  return c.json(journal);
});
