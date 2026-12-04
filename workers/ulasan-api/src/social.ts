/** Tags (free text, normalised) and emoji reactions. */

export const MAX_TAGS = 6;
export const REACTIONS = [
	"setuju",
	"suka",
	"lucu",
	"wah",
	"sedih",
	"kesal",
	"mantap",
] as const;
export type Reaction = (typeof REACTIONS)[number];
const REACTIONS_PER_HOUR = 300;
const TAG_MIN = 2;
const TAG_MAX = 24;

// Tags are public labels on many posts, so slurs and insults are refused outright.
const BANNED = [
	"anjing",
	"anjeng",
	"babi",
	"bangsat",
	"bajingan",
	"kontol",
	"memek",
	"ngentot",
	"entot",
	"jancok",
	"jancuk",
	"asu",
	"goblok",
	"goblog",
	"tolol",
	"bego",
	"idiot",
	"kampret",
	"keparat",
	"brengsek",
	"pelacur",
	"lonte",
	"perek",
	"fuck",
	"shit",
	"bitch",
	"porn",
	"bokep",
	"sange",
];

export function normaliseTag(raw: unknown): string | null {
	if (typeof raw !== "string") return null;
	const tag = raw
		.toLowerCase()
		.replace(/^#+/, "")
		.replace(/[^\p{L}\p{N} -]/gu, "")
		.replace(/\s+/g, " ")
		.trim();
	return tag.length >= TAG_MIN && tag.length <= TAG_MAX ? tag : null;
}

/** The cleaned, de-duplicated tags, or the message to show the user. */
export function checkTags(
	raw: unknown,
): { tags: string[] } | { error: string } {
	if (raw === undefined) return { tags: [] };
	if (!Array.isArray(raw) || raw.length > MAX_TAGS)
		return { error: `Maksimal ${MAX_TAGS} tag.` };
	const tags: string[] = [];
	for (const item of raw) {
		const tag = normaliseTag(item);
		if (!tag)
			return {
				error: `Tag ${TAG_MIN}–${TAG_MAX} karakter, huruf dan angka saja.`,
			};
		const squashed = tag.replace(/[^a-z]/g, "");
		if (BANNED.some((w) => tag.split(/[ -]/).includes(w) || squashed === w))
			return { error: `Tag "${tag}" tidak boleh.` };
		if (!tags.includes(tag)) tags.push(tag);
	}
	return { tags };
}

export function saveTags(db: D1Database, postId: number, tags: string[]) {
	return db.batch(
		tags.map((t) =>
			db
				.prepare(
					"INSERT OR IGNORE INTO post_tags (post_id, tag) VALUES (?1, ?2)",
				)
				.bind(postId, t),
		),
	);
}

export async function tagsFor(db: D1Database, postIds: number[]) {
	const out = new Map<number, string[]>();
	if (postIds.length === 0) return out;
	const marks = postIds.map((_, i) => `?${i + 1}`).join(",");
	const { results } = await db
		.prepare(
			`SELECT post_id AS postId, tag FROM post_tags WHERE post_id IN (${marks}) ORDER BY tag`,
		)
		.bind(...postIds)
		.all<{ postId: number; tag: string }>();
	for (const r of results)
		out.set(r.postId, [...(out.get(r.postId) ?? []), r.tag]);
	return out;
}

/** Most used tags on visible posts, optionally starting with a prefix. */
export async function popularTags(db: D1Database, prefix: string, limit = 12) {
	const p = normaliseTag(prefix) ?? "";
	const { results } = await db
		.prepare(
			`SELECT t.tag, COUNT(*) AS n FROM post_tags t JOIN posts p ON p.id = t.post_id
			 WHERE p.hidden = 0 AND t.tag LIKE ?1 ESCAPE '\\'
			 GROUP BY t.tag ORDER BY n DESC, t.tag LIMIT ?2`,
		)
		.bind(
			`${p.replace(/[\\%_]/g, (c) => `\\${c}`)}%`,
			Math.min(100, Math.max(1, limit)),
		)
		.all<{ tag: string; n: number }>();
	return results;
}

export type ReactionSummary = {
	counts: Partial<Record<Reaction, number>>;
	mine: Reaction[];
};

export async function reactionsFor(
	db: D1Database,
	postIds: number[],
	author: string | null,
) {
	const out = new Map<number, ReactionSummary>();
	for (const id of postIds) out.set(id, { counts: {}, mine: [] });
	if (postIds.length === 0) return out;
	const marks = postIds.map((_, i) => `?${i + 2}`).join(",");
	const { results } = await db
		.prepare(
			`SELECT post_id AS postId, kind, COUNT(*) AS n, MAX(author = ?1) AS mine
			 FROM reactions WHERE post_id IN (${marks}) GROUP BY post_id, kind`,
		)
		.bind(author ?? "", ...postIds)
		.all<{ postId: number; kind: Reaction; n: number; mine: number }>();
	for (const r of results) {
		const s = out.get(r.postId);
		if (!s) continue;
		s.counts[r.kind] = r.n;
		if (r.mine) s.mine.push(r.kind);
	}
	return out;
}

/** Turns one reaction on or off for this device; returns the post's new summary. */
export async function toggleReaction(
	db: D1Database,
	postId: number,
	kind: string,
	author: string,
	ipHash: string,
): Promise<ReactionSummary | { error: string; status: number }> {
	if (!(REACTIONS as readonly string[]).includes(kind))
		return { error: "Reaksi tidak dikenal.", status: 400 };
	const post = await db
		.prepare("SELECT id FROM posts WHERE id = ?1 AND hidden = 0")
		.bind(postId)
		.first();
	if (!post) return { error: "Ulasan tidak ditemukan.", status: 404 };

	const removed = await db
		.prepare(
			"DELETE FROM reactions WHERE post_id = ?1 AND kind = ?2 AND author = ?3",
		)
		.bind(postId, kind, author)
		.run();
	if (removed.meta.changes === 0) {
		const now = Date.now();
		const recent = await db
			.prepare(
				"SELECT COUNT(*) AS n FROM reactions WHERE ip_hash = ?1 AND created_at > ?2",
			)
			.bind(ipHash, now - 3_600_000)
			.first<{ n: number }>();
		if ((recent?.n ?? 0) >= REACTIONS_PER_HOUR)
			return { error: "Terlalu banyak reaksi. Coba lagi nanti.", status: 429 };
		await db
			.prepare(
				"INSERT INTO reactions (post_id, kind, author, ip_hash, created_at) VALUES (?1, ?2, ?3, ?4, ?5)",
			)
			.bind(postId, kind, author, ipHash, now)
			.run();
	}
	return (
		(await reactionsFor(db, [postId], author)).get(postId) ?? {
			counts: {},
			mine: [],
		}
	);
}
