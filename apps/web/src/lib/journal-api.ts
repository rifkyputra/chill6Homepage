export type Preferences = { theme: "light" | "dark" | "system"; palette: "neutral" | "rose" | "sage" };
export type Me = { user: { id: string; name: string; username: string }; preferences: Preferences };
export type Page<T> = { items: T[]; nextCursor: string | null };
export type Journal = {
  id: string; kind: "personal" | "shared"; ownerId: string; title: string; revision: number;
  capabilities: { canRename: boolean; canDelete: boolean; canInvite: boolean; canRemoveMembers: boolean; canLeave: boolean; canCreateEntry: boolean };
};
export type Block =
  | { type: "paragraph" | "quote"; text: string }
  | { type: "heading"; level: 1 | 2 | 3; text: string }
  | { type: "image"; assetId: string; caption: string }
  | { type: "divider" }
  | { type: "sticker"; stickerId: "heart" | "star" | "flower" | "sparkle" };
export type JournalDocument = { schemaVersion: 1; style: { paper: "plain" | "warm" | "rose" | "sage"; font: "sans" | "serif" | "handwritten" }; blocks: Block[] };
export type EditableEntry = { title: string; entryDate: string; timezone: string; document: JournalDocument };
export type Entry = EditableEntry & { id: string; journalId: string; authorId: string; state: "draft" | "published"; revision: number; createdAt: number; updatedAt: number; publishedAt: number | null };
export type EntrySummary = Omit<Entry, "document"> & { excerpt: string; author: { userId: string; name: string } };
export type Member = { userId: string; name: string };
export type Invite = { id: string; username: string; expiresAt: number };
export type CalendarDay = { date: string; count: number };

// Only this dedicated origin receives journal credentials; never the public review API.
const base = (import.meta.env.VITE_JOURNAL_API_URL || "https://journal-api.chill6.space").replace(/\/$/, "");
export const journalMediaUrl = (id: string) => `${base}/v1/media/${encodeURIComponent(id)}/content`;
export class JournalApiError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}
export async function journalRequest<T>(path: string, options: { method?: string; body?: unknown; revision?: number; signal?: AbortSignal } = {}): Promise<T> {
  const headers = new Headers();
  if (options.revision !== undefined) headers.set("If-Match", `"${options.revision}"`);
  const raw = options.body instanceof Blob;
  if (options.body !== undefined) headers.set("Content-Type", raw ? (options.body as Blob).type : "application/json");
  let response: Response;
  try {
    response = await fetch(`${base}${path}`, {
      method: options.method || "GET", headers, credentials: "include", cache: "no-store", referrerPolicy: "no-referrer",
      body: options.body === undefined ? undefined : raw ? options.body as Blob : JSON.stringify(options.body),
      signal: options.signal,
    });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    throw new JournalApiError(0, "NETWORK", "Koneksi terputus. Status permintaan belum diketahui; tulisan tetap di tab ini. Periksa koneksi lalu coba lagi.");
  }
  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    if (response.status === 401 && path.startsWith("/v1/") && path !== "/v1/me") window.dispatchEvent(new Event("journal:unauthorized"));
    const code = payload?.error?.code || payload?.code || `HTTP_${response.status}`;
    const messages: Record<number, string> = {
      400: "Periksa isian dan batas panjang tulisan, lalu coba lagi.",
      401: "Username atau password tidak cocok, atau sesi telah berakhir.",
      403: "Akun ini tidak memiliki izin untuk tindakan tersebut.",
      404: "Tidak ditemukan atau aksesmu sudah dicabut.",
      409: "Data sudah digunakan atau masih terhubung. Muat ulang lalu coba lagi.",
      412: "Ada perubahan dari perangkat lain. Tulisanmu belum ditimpa.",
      413: "File atau tulisan terlalu besar.",
      429: "Terlalu banyak permintaan. Tunggu sebentar sebelum mencoba lagi.",
    };
    throw new JournalApiError(response.status, code, messages[response.status] || "Permintaan gagal. Coba lagi; perubahan belum dikonfirmasi.");
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}
export function journalError(error: unknown): string { return error instanceof Error ? error.message : "Permintaan gagal. Coba lagi."; }
export function localJournalDate(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}
