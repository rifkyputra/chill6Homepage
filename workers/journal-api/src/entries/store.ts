import { ENTRY_ACCESS, JOURNAL_ACCESS } from "../db/access";
import type { RequestContext } from "../env";
import type {
  CalendarQuery,
  CalendarDay,
  CreateEntryInput,
  EditableEntry,
  EntryCursor,
  TimelineQuery,
} from "./contracts";

export interface EntryRow {
  id: string;
  journal_id: string;
  author_id: string;
  state: "draft" | "published";
  title: string;
  entry_date: string;
  timezone: string;
  document_json: string;
  content_text: string;
  revision: number;
  created_at: number;
  updated_at: number;
  published_at: number | null;
  deleted_at: number | null;
}
export interface EntryIdentity {
  journal_id: string;
  author_id: string;
  deleted_at: number | null;
}
export interface SummaryRow {
  id: string;
  journal_id: string;
  author_id: string;
  author_name: string;
  state: "draft" | "published";
  title: string;
  entry_date: string;
  timezone: string;
  excerpt: string;
  revision: number;
  created_at: number;
  updated_at: number;
  published_at: number | null;
}

// Bound document and entry ID: both validation and mutations use this same invariant.
const READY_IMAGES = `NOT EXISTS (SELECT 1 FROM json_each(?, '$.blocks') image WHERE json_extract(image.value, '$.type')='image' AND NOT EXISTS (SELECT 1 FROM media_assets asset WHERE asset.id=json_extract(image.value, '$.assetId') AND asset.entry_id=? AND asset.state='ready'))`;

export async function canReadJournal(
  ctx: RequestContext,
  journalId: string,
): Promise<boolean> {
  const row = await ctx.db
    .prepare(
      `SELECT 1 AS allowed FROM journals j WHERE j.id=? AND ${JOURNAL_ACCESS}`,
    )
    .bind(journalId, ctx.actor.userId, ctx.actor.userId)
    .first();
  return row !== null;
}

export async function findEntry(
  ctx: RequestContext,
  id: string,
): Promise<EntryRow | null> {
  return ctx.db
    .prepare(
      `SELECT e.* FROM entries e JOIN journals j ON j.id=e.journal_id WHERE e.id=? AND ${ENTRY_ACCESS}`,
    )
    .bind(id, ctx.actor.userId, ctx.actor.userId, ctx.actor.userId)
    .first<EntryRow>();
}

export async function findIdentity(
  ctx: RequestContext,
  id: string,
): Promise<EntryIdentity | null> {
  // Used only for generic ID_CONFLICT classification, never returned to clients.
  return ctx.db
    .prepare("SELECT journal_id,author_id,deleted_at FROM entries WHERE id=?")
    .bind(id)
    .first<EntryIdentity>();
}

export async function documentAssetsReady(
  ctx: RequestContext,
  id: string,
  documentJson: string,
): Promise<boolean> {
  const row = await ctx.db
    .prepare(`SELECT ${READY_IMAGES} AS ready`)
    .bind(documentJson, id)
    .first<{ ready: number }>();
  return row?.ready === 1;
}

export async function insertEntry(
  ctx: RequestContext,
  journalId: string,
  input: CreateEntryInput,
  documentJson: string,
  contentText: string,
): Promise<EntryRow | null> {
  return ctx.db
    .prepare(
      `INSERT INTO entries (id,journal_id,author_id,state,title,entry_date,timezone,document_json,content_text,revision,created_at,updated_at,published_at,deleted_at) SELECT ?,?,?,'draft',?,?,?,?,?,1,?,?,NULL,NULL WHERE EXISTS (SELECT 1 FROM journals j WHERE j.id=? AND ${JOURNAL_ACCESS}) AND ${READY_IMAGES} ON CONFLICT(id) DO NOTHING RETURNING *`,
    )
    .bind(
      input.id,
      journalId,
      ctx.actor.userId,
      input.title,
      input.entryDate,
      input.timezone,
      documentJson,
      contentText,
      ctx.now,
      ctx.now,
      journalId,
      ctx.actor.userId,
      ctx.actor.userId,
      documentJson,
      input.id,
    )
    .first<EntryRow>();
}

export async function updateEntry(
  ctx: RequestContext,
  id: string,
  input: EditableEntry,
  expectedRevision: number,
  documentJson: string,
  contentText: string,
): Promise<EntryRow | null> {
  return ctx.db
    .prepare(
      `UPDATE entries AS e SET title=?,entry_date=?,timezone=?,document_json=?,content_text=?,revision=revision+1,updated_at=? WHERE e.id=? AND e.author_id=? AND e.deleted_at IS NULL AND e.revision=? AND EXISTS (SELECT 1 FROM journals j WHERE j.id=e.journal_id AND ${JOURNAL_ACCESS}) AND ${READY_IMAGES} RETURNING *`,
    )
    .bind(
      input.title,
      input.entryDate,
      input.timezone,
      documentJson,
      contentText,
      ctx.now,
      id,
      ctx.actor.userId,
      expectedRevision,
      ctx.actor.userId,
      ctx.actor.userId,
      documentJson,
      id,
    )
    .first<EntryRow>();
}

export async function setPublished(
  ctx: RequestContext,
  id: string,
  expectedRevision: number,
  documentJson: string,
): Promise<EntryRow | null> {
  return ctx.db
    .prepare(
      `UPDATE entries AS e SET state='published',published_at=COALESCE(published_at,?),revision=revision+1,updated_at=? WHERE e.id=? AND e.author_id=? AND e.deleted_at IS NULL AND e.revision=? AND EXISTS (SELECT 1 FROM journals j WHERE j.id=e.journal_id AND ${JOURNAL_ACCESS}) AND ${READY_IMAGES} RETURNING *`,
    )
    .bind(
      ctx.now,
      ctx.now,
      id,
      ctx.actor.userId,
      expectedRevision,
      ctx.actor.userId,
      ctx.actor.userId,
      documentJson,
      id,
    )
    .first<EntryRow>();
}

export async function tombstoneEntry(
  ctx: RequestContext,
  id: string,
  expectedRevision: number,
): Promise<boolean> {
  const row = await ctx.db
    .prepare(
      `UPDATE entries AS e SET deleted_at=?,updated_at=?,revision=revision+1 WHERE e.id=? AND e.author_id=? AND e.deleted_at IS NULL AND e.revision=? AND EXISTS (SELECT 1 FROM journals j WHERE j.id=e.journal_id AND ${JOURNAL_ACCESS}) RETURNING id`,
    )
    .bind(
      ctx.now,
      ctx.now,
      id,
      ctx.actor.userId,
      expectedRevision,
      ctx.actor.userId,
      ctx.actor.userId,
    )
    .first<{ id: string }>();
  return row !== null;
}

export async function querySummaries(
  ctx: RequestContext,
  journalId: string,
  input: TimelineQuery,
  after: EntryCursor | undefined,
  ftsQuery?: string,
): Promise<SummaryRow[]> {
  const clauses = [`e.journal_id=?`, ENTRY_ACCESS];
  const bindings: (string | number)[] = [
    journalId,
    ctx.actor.userId,
    ctx.actor.userId,
    ctx.actor.userId,
  ];
  if (input.from) {
    clauses.push("e.entry_date>=?");
    bindings.push(input.from);
  }
  if (input.to) {
    clauses.push("e.entry_date<=?");
    bindings.push(input.to);
  }
  if (after) {
    clauses.push("(e.entry_date,e.id)<(?,?)");
    bindings.push(after.entryDate, after.id);
  }
  if (ftsQuery !== undefined) {
    clauses.push("entries_fts MATCH ?");
    bindings.push(ftsQuery);
  }
  bindings.push(input.limit + 1);
  const rows = await ctx.db
    .prepare(
      `SELECT e.id,e.journal_id,e.author_id,u.name AS author_name,e.state,e.title,e.entry_date,e.timezone,substr(e.content_text,1,240) AS excerpt,e.revision,e.created_at,e.updated_at,e.published_at FROM entries e JOIN journals j ON j.id=e.journal_id JOIN user u ON u.id=e.author_id ${ftsQuery === undefined ? "" : "JOIN entries_fts ON entries_fts.rowid=e.rowid"} WHERE ${clauses.join(" AND ")} ORDER BY e.entry_date DESC,e.id DESC LIMIT ?`,
    )
    .bind(...bindings)
    .all<SummaryRow>();
  return rows.results;
}

export async function queryCalendar(
  ctx: RequestContext,
  journalId: string,
  input: CalendarQuery,
  ftsQuery?: string,
): Promise<CalendarDay[]> {
  const result = await ctx.db.prepare(
    `SELECT e.entry_date AS date,count(*) AS count FROM entries e JOIN journals j ON j.id=e.journal_id ${ftsQuery === undefined ? "" : "JOIN entries_fts ON entries_fts.rowid=e.rowid"} WHERE e.journal_id=? AND ${ENTRY_ACCESS} AND e.entry_date>=? AND e.entry_date<=? ${ftsQuery === undefined ? "" : "AND entries_fts MATCH ?"} GROUP BY e.entry_date ORDER BY e.entry_date`,
  ).bind(journalId, ctx.actor.userId, ctx.actor.userId, ctx.actor.userId, input.from, input.to, ...(ftsQuery === undefined ? [] : [ftsQuery])).all<CalendarDay>();
  return result.results;
}
