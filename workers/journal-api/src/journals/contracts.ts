import { z } from "zod";
import type { Page, PageInput } from "../env";
import { invalid } from "../http/errors";
import { usernameSchema } from "../identity/username";

const title = z
  .string()
  .trim()
  .refine((value) => {
    let length = 0;
    for (const character of value) {
      if (character === "\0" || ++length > 80) return false;
    }
    return length > 0;
  });
export const createJournalSchema = z
  .object({
    id: z.string().uuid(),
    kind: z.enum(["personal", "shared"]),
    title,
  })
  .strict();
export const renameJournalSchema = z.object({ title }).strict();
export const createInviteSchema = z
  .object({ username: usernameSchema })
  .strict();
export const acceptInviteSchema = z
  .object({ token: z.string().min(1).max(256) })
  .strict();
export const pageSchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(50).optional(),
    cursor: z.string().min(1).max(2048).optional(),
  })
  .strict();
export interface CreateJournalInput {
  id: string;
  kind: "personal" | "shared";
  title: string;
}
export interface JournalView {
  id: string;
  kind: "personal" | "shared";
  ownerId: string;
  title: string;
  revision: number;
  capabilities: {
    canRename: boolean;
    canDelete: boolean;
    canInvite: boolean;
    canRemoveMembers: boolean;
    canLeave: boolean;
    canCreateEntry: boolean;
  };
}
export interface MemberView {
  userId: string;
  name: string;
}
export interface InviteView {
  id: string;
  username: string;
  expiresAt: number;
}
export interface CreatedInvite {
  id: string;
  token: string;
  expiresAt: number;
}
export interface JournalCreation {
  journal: JournalView;
  created: boolean;
}
export interface JournalRow {
  id: string;
  kind: "personal" | "shared";
  owner_id: string;
  title: string;
  revision: number;
  created_at: number;
  deleted_at: number | null;
}
export interface MemberRow {
  user_id: string;
  name: string;
  joined_at: number;
}
export interface InviteRow {
  id: string;
  invited_username: string;
  expires_at: number;
  created_at: number;
}
export interface Cursor {
  scope: string;
  time: number;
  id: string;
}
export interface Window {
  limit: number;
  cursor: Cursor | null;
  scope: string;
}
const cursorSchema = z
  .object({
    scope: z.string(),
    time: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    id: z.string().min(1).max(256),
  })
  .strict();

export function pagination(
  input: PageInput,
  type: "journals" | "members" | "invites",
  actorId: string,
  journalId = "",
): Window {
  const parsed = pageSchema.safeParse(input);
  if (!parsed.success) invalid();
  const scope = JSON.stringify([type, actorId, journalId]);
  let cursor: Cursor | null = null;
  if (parsed.data.cursor) {
    try {
      const encoded = parsed.data.cursor.replace(/-/g, "+").replace(/_/g, "/");
      cursor = cursorSchema.parse(
        JSON.parse(decodeURIComponent(atob(encoded))),
      );
    } catch {
      invalid("Cursor tidak valid.");
    }
    if (cursor.scope !== scope) invalid("Cursor tidak sesuai.");
  }
  return { limit: parsed.data.limit ?? 20, cursor, scope };
}

export function pageResult<T>(
  items: T[],
  window: Window,
  last: { time: number; id: string } | undefined,
  hasMore: boolean,
): Page<T> {
  const nextCursor =
    hasMore && last
      ? btoa(
          encodeURIComponent(JSON.stringify({ scope: window.scope, ...last })),
        )
          .replace(/\+/g, "-")
          .replace(/\//g, "_")
          .replace(/=+$/, "")
      : null;
  return { items, nextCursor };
}

export function journalView(row: JournalRow, actorId: string): JournalView {
  const owner = row.owner_id === actorId;
  return {
    id: row.id,
    kind: row.kind,
    ownerId: row.owner_id,
    title: row.title,
    revision: row.revision,
    capabilities: {
      canRename: owner,
      canDelete: owner,
      canInvite: owner && row.kind === "shared",
      canRemoveMembers: owner && row.kind === "shared",
      canLeave: !owner && row.kind === "shared",
      canCreateEntry: true,
    },
  };
}
