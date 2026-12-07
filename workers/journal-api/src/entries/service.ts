import type { Page, RequestContext } from "../env";
import { AppError, invalid, notFound } from "../http/errors";
import {
  cursorSchema,
  type CalendarQuery,
  type CalendarDay,
  type CreateEntryInput,
  type EditableEntry,
  type EntryCursor,
  type EntrySummary,
  type EntryView,
  type SearchQuery,
  type TimelineQuery,
} from "./contracts";
import {
  assertPublishable,
  deriveContentText,
  type JournalDocumentV1,
} from "./document";
import * as store from "./store";

function entryView(row: store.EntryRow): EntryView {
  return {
    id: row.id,
    journalId: row.journal_id,
    authorId: row.author_id,
    state: row.state,
    title: row.title,
    entryDate: row.entry_date,
    timezone: row.timezone,
    document: JSON.parse(row.document_json) as JournalDocumentV1,
    revision: row.revision,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    publishedAt: row.published_at,
  };
}

async function writableEntry(
  ctx: RequestContext,
  id: string,
  expectedRevision: number,
): Promise<store.EntryRow> {
  const row = await store.findEntry(ctx, id);
  if (!row) notFound();
  if (row.author_id !== ctx.actor.userId)
    throw new AppError("FORBIDDEN", 403, "Hanya penulis dapat mengubah entri.");
  if (row.revision !== expectedRevision)
    throw new AppError("REVISION_CONFLICT", 412, "Entri telah berubah.");
  return row;
}

async function validateAssets(
  ctx: RequestContext,
  id: string,
  document: JournalDocumentV1,
  documentJson: string,
): Promise<void> {
  if (
    document.blocks.some((block) => block.type === "image") &&
    !(await store.documentAssetsReady(ctx, id, documentJson))
  )
    invalid("Gambar harus siap dan dimiliki entri ini.");
}

async function retryEntry(
  ctx: RequestContext,
  journalId: string,
  id: string,
  identity: store.EntryIdentity,
): Promise<EntryView> {
  if (
    identity.author_id !== ctx.actor.userId ||
    identity.journal_id !== journalId ||
    identity.deleted_at !== null
  )
    throw new AppError("ID_CONFLICT", 409, "ID sudah digunakan.");
  const row = await store.findEntry(ctx, id);
  if (!row) notFound();
  return entryView(row);
}

export interface CreatedEntry {
  entry: EntryView;
  created: boolean;
}
export async function createEntry(
  ctx: RequestContext,
  journalId: string,
  input: CreateEntryInput,
): Promise<CreatedEntry> {
  if (!(await store.canReadJournal(ctx, journalId))) notFound();
  const existing = await store.findIdentity(ctx, input.id);
  if (existing)
    return {
      entry: await retryEntry(ctx, journalId, input.id, existing),
      created: false,
    };
  const documentJson = JSON.stringify(input.document);
  await validateAssets(ctx, input.id, input.document, documentJson);
  const row = await store.insertEntry(
    ctx,
    journalId,
    input,
    documentJson,
    deriveContentText(input.document),
  );
  if (row) return { entry: entryView(row), created: true };
  // A conditional zero-row insert is not success: reclassify using current access.
  if (!(await store.canReadJournal(ctx, journalId))) notFound();
  const concurrent = await store.findIdentity(ctx, input.id);
  if (concurrent)
    return {
      entry: await retryEntry(ctx, journalId, input.id, concurrent),
      created: false,
    };
  invalid("Gambar harus siap dan dimiliki entri ini.");
}

export async function getEntry(
  ctx: RequestContext,
  id: string,
): Promise<EntryView> {
  const row = await store.findEntry(ctx, id);
  if (!row) notFound();
  return entryView(row);
}

export async function replaceEntry(
  ctx: RequestContext,
  id: string,
  input: EditableEntry,
  expectedRevision: number,
): Promise<EntryView> {
  const current = await writableEntry(ctx, id, expectedRevision);
  if (current.state === "published")
    assertPublishable(input.title, input.document);
  const documentJson = JSON.stringify(input.document);
  await validateAssets(ctx, id, input.document, documentJson);
  const row = await store.updateEntry(
    ctx,
    id,
    input,
    expectedRevision,
    documentJson,
    deriveContentText(input.document),
  );
  if (row) return entryView(row);
  await writableEntry(ctx, id, expectedRevision);
  invalid("Gambar harus siap dan dimiliki entri ini.");
}

export async function publishEntry(
  ctx: RequestContext,
  id: string,
  expectedRevision: number,
): Promise<EntryView> {
  const current = await writableEntry(ctx, id, expectedRevision);
  const document = JSON.parse(current.document_json) as JournalDocumentV1;
  assertPublishable(current.title, document);
  await validateAssets(ctx, id, document, current.document_json);
  const row = await store.setPublished(
    ctx,
    id,
    expectedRevision,
    current.document_json,
  );
  if (row) return entryView(row);
  await writableEntry(ctx, id, expectedRevision);
  invalid("Gambar harus siap dan dimiliki entri ini.");
}

export async function deleteEntry(
  ctx: RequestContext,
  id: string,
  expectedRevision: number,
): Promise<void> {
  if (await store.tombstoneEntry(ctx, id, expectedRevision)) return;
  await writableEntry(ctx, id, expectedRevision);
  notFound();
}

function literalSearch(query?: string): string | undefined {
  return query === undefined ? undefined : query.trim().split(/\s+/u)
    .map(token => `"${token.replaceAll('"', '""')}"`).join(" AND ");
}

export async function calendarEntries(
  ctx: RequestContext,
  journalId: string,
  input: CalendarQuery,
): Promise<{ days: CalendarDay[] }> {
  if (!(await store.canReadJournal(ctx, journalId))) notFound();
  return { days: await store.queryCalendar(ctx, journalId, input, literalSearch(input.query)) };
}

async function discoverEntries(
  ctx: RequestContext,
  journalId: string,
  input: TimelineQuery,
  query?: string,
): Promise<Page<EntrySummary>> {
  if (!(await store.canReadJournal(ctx, journalId))) notFound();
  const filter = JSON.stringify([
    ctx.actor.userId,
    journalId,
    query === undefined ? "timeline" : "search",
    input.from ?? null,
    input.to ?? null,
    query ?? null,
  ]);
  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(filter)),
  );
  const fingerprint = Array.from(digest, (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  let after: EntryCursor | undefined;
  if (input.cursor) {
    try {
      if (!/^[A-Za-z0-9_-]+$/.test(input.cursor)) invalid();
      const encoded = input.cursor.replaceAll("-", "+").replaceAll("_", "/");
      const parsed = cursorSchema.safeParse(
        JSON.parse(
          atob(encoded.padEnd(Math.ceil(encoded.length / 4) * 4, "=")),
        ),
      );
      if (!parsed.success || parsed.data.fingerprint !== fingerprint) invalid();
      after = parsed.data;
    } catch {
      invalid("Cursor tidak valid.");
    }
  }
  // Every whitespace-separated token is a quoted FTS literal, including operator words.
  const ftsQuery = literalSearch(query);
  const rows = await store.querySummaries(
    ctx,
    journalId,
    input,
    after,
    ftsQuery,
  );
  const hasMore = rows.length > input.limit;
  if (hasMore) rows.pop();
  const items: EntrySummary[] = rows.map((row) => ({
    id: row.id,
    journalId: row.journal_id,
    authorId: row.author_id,
    author: { userId: row.author_id, name: row.author_name },
    state: row.state,
    title: row.title,
    entryDate: row.entry_date,
    timezone: row.timezone,
    excerpt: row.excerpt,
    revision: row.revision,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    publishedAt: row.published_at,
  }));
  const last = items[items.length - 1];
  const nextCursor =
    hasMore && last
      ? btoa(
          JSON.stringify({
            entryDate: last.entryDate,
            id: last.id,
            fingerprint,
          }),
        )
          .replaceAll("+", "-")
          .replaceAll("/", "_")
          .replace(/=+$/, "")
      : null;
  return { items, nextCursor };
}

export async function listEntries(
  ctx: RequestContext,
  journalId: string,
  input: TimelineQuery,
): Promise<Page<EntrySummary>> {
  return discoverEntries(ctx, journalId, input);
}

export async function searchEntries(
  ctx: RequestContext,
  journalId: string,
  input: SearchQuery,
): Promise<Page<EntrySummary>> {
  return discoverEntries(ctx, journalId, input, input.query);
}
