/**
 * chill6 ulasan API: anonymous place reviews.
 *
 *   GET  /posts?sort=new|old|top&cursor=&q=&media=any|photo|video&since=1d|7d|30d   visible posts from the last 30 days at most, 20 per page
 *   POST /posts               { place, body, token } + X-Chill6-Device header; token = Turnstile
 *   POST /posts/:id/report    hides a post after REPORTS_TO_HIDE distinct reporters
 *   POST /media               one compressed photo/video (see media.ts); POST /posts { media: [ids] }
 *   GET  /media/:id           the file, while its post is visible
 *   POST /posts/:id/reactions { kind } toggles this device's reaction; GET /tags?q= popular tags
 *   POST /posts also takes { tags: [...] } (free text, max 6); GET /posts also filters by &tag=
 *   POST /posts also takes an optional pin { lat, lng } for the place; posts return lat/lng (null without a pin)
 *   GET  /pins?q=&media=&tag=&since=   every visible pinned post for the map (id, place, excerpt, lat, lng), max 1000
 *
 * Nothing identifying is stored: device tokens and IPs are kept only as salted hashes.
 */

import {
	attach,
	deleteOrphans,
	MAX_MEDIA_PER_POST,
	type MediaItem,
	mediaFor,
	ownsUnattached,
	serve,
	upload,
} from "./media";
import {
	checkTags,
	popularTags,
	type ReactionSummary,
	reactionsFor,
	saveTags,
	tagsFor,
	toggleReaction,
} from "./social";

interface Env {
	DB: D1Database;
	MEDIA: R2Bucket;
	HASH_SALT: string;
	TURNSTILE_SECRET: string;
}

const ALLOWED_ORIGINS = new Set([
	"https://chill6.space",
	"http://localhost:3001",
]);
const PAGE_SIZE = 20;
const MAX_PINS = 1000;
const POSTS_PER_HOUR = 5;
const REPORTS_TO_HIDE = 3;
const PLACE_MIN = 2;
const PLACE_MAX = 80;
const BODY_MIN = 10;
const BODY_MAX = 2000;

const ADJECTIVES = [
	"kucing",
	"lampu",
	"angin",
	"hujan",
	"kopi",
	"bulan",
	"senja",
	"ombak",
	"daun",
	"awan",
	"pasir",
	"kabut",
	"embun",
	"bintang",
	"batu",
	"pohon",
];
const NOUNS = [
	"oranye",
	"temaram",
	"sunyi",
	"malam",
	"pagi",
	"biru",
	"hijau",
	"kelabu",
	"hangat",
	"lembut",
	"jauh",
	"pelan",
	"terang",
	"sepi",
	"ramai",
	"tenang",
];

type Post = {
	id: number;
	handle: string;
	place: string;
	body: string;
	createdAt: number;
	lat: number | null;
	lng: number | null;
	media?: MediaItem[];
	tags?: string[];
	reactions?: ReactionSummary;
};

export default {
	async fetch(request: Request, env: Env): Promise<Response> {
		const origin = request.headers.get("Origin") ?? "";
		const cors: Record<string, string> = ALLOWED_ORIGINS.has(origin)
			? {
					"Access-Control-Allow-Origin": origin,
					"Access-Control-Allow-Methods": "GET, POST, OPTIONS",
					"Access-Control-Allow-Headers":
						"Content-Type, X-Chill6-Device, X-Media-Width, X-Media-Height",
					"Access-Control-Max-Age": "86400",
					Vary: "Origin",
				}
			: { Vary: "Origin" };

		if (request.method === "OPTIONS")
			return new Response(null, { status: 204, headers: cors });

		const json = (data: unknown, status = 200) =>
			new Response(JSON.stringify(data), {
				status,
				headers: { ...cors, "Content-Type": "application/json; charset=utf-8" },
			});
		const fail = (status: number, message: string) =>
			json({ error: message }, status);

		if (!env.HASH_SALT) return fail(503, "Ulasan belum siap. Coba lagi nanti.");

		try {
			const url = new URL(request.url);
			const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";

			if (url.pathname === "/posts" && request.method === "GET") {
				// sort: new (default) | old | top. cursor: the last id for new/old, an offset for top.
				// "before" is the cursor name older clients send.
				const sort = url.searchParams.get("sort") ?? "new";
				if (sort !== "new" && sort !== "old" && sort !== "top")
					return fail(400, "Urutan tidak dikenal.");
				const cursor = Number(
					url.searchParams.get("cursor") ?? url.searchParams.get("before"),
				);
				const hasCursor = Number.isInteger(cursor) && cursor > 0;
				const where = ["hidden = 0"];
				const args: (string | number)[] = [];
				if (hasCursor && sort !== "top") {
					where.push(sort === "new" ? "id < ?" : "id > ?");
					args.push(cursor);
				}

				filterWhere(url, where, args);

				const order = {
					new: "id DESC",
					old: "id ASC",
					top: "(SELECT COUNT(*) FROM reactions r WHERE r.post_id = posts.id) DESC, id DESC",
				}[sort];
				const offset = sort === "top" && hasCursor ? cursor : 0;
				const { results } = await env.DB.prepare(
					`SELECT id, handle, place, body, created_at AS createdAt, lat, lng FROM posts
					 WHERE ${where.join(" AND ")} ORDER BY ${order} LIMIT ? OFFSET ?`,
				)
					.bind(...args, PAGE_SIZE, offset)
					.all<Post>();
				const next =
					results.length < PAGE_SIZE
						? null
						: sort === "top"
							? offset + PAGE_SIZE
							: results[results.length - 1].id;
				const ids = results.map((p) => p.id);
				const viewer = await viewerOf(request, env);
				const [media, tags, reactions] = await Promise.all([
					mediaFor(env, ids),
					tagsFor(env.DB, ids),
					reactionsFor(env.DB, ids, viewer),
				]);
				const posts = results.map((p) => ({
					...p,
					media: media.get(p.id) ?? [],
					tags: tags.get(p.id) ?? [],
					reactions: reactions.get(p.id),
				}));
				return json({ posts, next });
			}

			if (url.pathname === "/pins" && request.method === "GET") {
				// Every visible pinned post matching the same filters as the timeline, newest first.
				const where = ["hidden = 0", "lat IS NOT NULL", "lng IS NOT NULL"];
				const args: (string | number)[] = [];
				filterWhere(url, where, args);
				const { results } = await env.DB.prepare(
					`SELECT id, place, substr(body, 1, 140) AS excerpt, lat, lng FROM posts
					 WHERE ${where.join(" AND ")} ORDER BY id DESC LIMIT ?`,
				)
					.bind(...args, MAX_PINS)
					.all<{
						id: number;
						place: string;
						excerpt: string;
						lat: number;
						lng: number;
					}>();
				return json({ pins: results });
			}

			if (url.pathname === "/posts" && request.method === "POST") {
				const device = request.headers.get("X-Chill6-Device") ?? "";
				if (!/^[0-9a-f-]{36}$/i.test(device))
					return fail(400, "Perangkat tidak dikenali. Muat ulang halaman.");

				let input: {
					place?: unknown;
					body?: unknown;
					token?: unknown;
					media?: unknown;
					tags?: unknown;
					lat?: unknown;
					lng?: unknown;
				};
				try {
					input = await request.json();
				} catch {
					return fail(400, "Format kiriman tidak valid.");
				}
				const place = clean(input.place);
				const body = cleanBody(input.body);
				if (place.length < PLACE_MIN || place.length > PLACE_MAX)
					return fail(400, `Nama tempat ${PLACE_MIN}–${PLACE_MAX} karakter.`);
				if (body.length < BODY_MIN || body.length > BODY_MAX)
					return fail(400, `Cerita ${BODY_MIN}–${BODY_MAX} karakter.`);
				const blocked = blockedContent(`${place} ${body}`);
				if (blocked) return fail(400, blocked);
				const checked = checkTags(input.tags);
				if ("error" in checked) return fail(400, checked.error);
				const pin = checkPin(input.lat, input.lng);
				if (pin === undefined) return fail(400, "Lokasi di peta tidak valid.");
				const mediaIds = Array.isArray(input.media) ? input.media : [];
				if (
					mediaIds.length > MAX_MEDIA_PER_POST ||
					!mediaIds.every(
						(id) => typeof id === "string" && /^[0-9a-f-]{36}$/.test(id),
					) ||
					new Set(mediaIds).size !== mediaIds.length
				)
					return fail(400, `Maksimal ${MAX_MEDIA_PER_POST} lampiran.`);

				if (!(await humanCheck(env.TURNSTILE_SECRET, input.token, ip)))
					return fail(403, "Verifikasi gagal. Centang ulang lalu kirim lagi.");

				const ipHash = await hash(env.HASH_SALT, `ip:${ip}`);
				const now = Date.now();
				const recent = await env.DB.prepare(
					"SELECT COUNT(*) AS n FROM posts WHERE ip_hash = ?1 AND created_at > ?2",
				)
					.bind(ipHash, now - 3_600_000)
					.first<{ n: number }>();
				if ((recent?.n ?? 0) >= POSTS_PER_HOUR)
					return fail(
						429,
						"Terlalu banyak tulisan dalam satu jam. Coba lagi nanti.",
					);

				const author = await hash(env.HASH_SALT, `device:${device}`);
				if (!(await ownsUnattached(env, author, mediaIds as string[])))
					return fail(400, "Lampiran tidak ditemukan. Unggah ulang.");
				const handle = handleFor(author);
				const row = await env.DB.prepare(
					`INSERT INTO posts (author, handle, place, body, ip_hash, created_at, lat, lng)
					 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8) RETURNING id`,
				)
					.bind(author, handle, place, body, ipHash, now, pin.lat, pin.lng)
					.first<{ id: number }>();
				const ids = mediaIds as string[];
				if (row && ids.length > 0) await attach(env, row.id, ids);
				if (row && checked.tags.length > 0)
					await saveTags(env.DB, row.id, checked.tags);
				const media = row
					? ((await mediaFor(env, [row.id])).get(row.id) ?? [])
					: [];
				return json(
					{
						post: {
							id: row?.id,
							handle,
							place,
							body,
							createdAt: now,
							lat: pin.lat,
							lng: pin.lng,
							media,
							tags: checked.tags,
							reactions: { counts: {}, mine: [] },
						},
					},
					201,
				);
			}

			if (url.pathname === "/media" && request.method === "POST") {
				const device = request.headers.get("X-Chill6-Device") ?? "";
				if (!/^[0-9a-f-]{36}$/i.test(device))
					return fail(400, "Perangkat tidak dikenali. Muat ulang halaman.");
				const author = await hash(env.HASH_SALT, `device:${device}`);
				const ipHash = await hash(env.HASH_SALT, `ip:${ip}`);
				return upload(request, env, author, ipHash, json, fail);
			}

			const file = url.pathname.match(/^\/media\/([0-9a-f-]{36})$/);
			if (file && (request.method === "GET" || request.method === "HEAD"))
				return serve(request, env, file[1], fail);

			const react = url.pathname.match(/^\/posts\/(\d+)\/reactions$/);
			if (react && request.method === "POST") {
				const author = await viewerOf(request, env);
				if (!author)
					return fail(400, "Perangkat tidak dikenali. Muat ulang halaman.");
				let input: { kind?: unknown };
				try {
					input = await request.json();
				} catch {
					return fail(400, "Format kiriman tidak valid.");
				}
				const result = await toggleReaction(
					env.DB,
					Number(react[1]),
					String(input.kind ?? ""),
					author,
					await hash(env.HASH_SALT, `ip:${ip}`),
				);
				return "error" in result
					? fail(result.status, result.error)
					: json({ reactions: result });
			}

			if (url.pathname === "/tags" && request.method === "GET")
				return json({
					tags: await popularTags(
						env.DB,
						url.searchParams.get("q") ?? "",
						Number(url.searchParams.get("limit")) || 12,
					),
				});

			const report = url.pathname.match(/^\/posts\/(\d+)\/report$/);
			if (report && request.method === "POST") {
				const id = Number(report[1]);
				const ipHash = await hash(env.HASH_SALT, `ip:${ip}`);
				const added = await env.DB.prepare(
					"INSERT OR IGNORE INTO reports (post_id, ip_hash, created_at) SELECT id, ?2, ?3 FROM posts WHERE id = ?1",
				)
					.bind(id, ipHash, Date.now())
					.run();
				if (added.meta.changes > 0) {
					await env.DB.prepare(
						"UPDATE posts SET reports = reports + 1, hidden = CASE WHEN reports + 1 >= ?2 THEN 1 ELSE hidden END WHERE id = ?1",
					)
						.bind(id, REPORTS_TO_HIDE)
						.run();
				}
				return json({ ok: true });
			}

			return fail(404, "Tidak ditemukan.");
		} catch (error) {
			console.error(error);
			return fail(500, "Server sedang bermasalah. Coba lagi sebentar.");
		}
	},

	async scheduled(_event, env) {
		await deleteOrphans(env);
	},
} satisfies ExportedHandler<Env>;

/** WHERE parts shared by GET /posts and GET /pins: q, media, tag (repeatable) and since. */
function filterWhere(url: URL, where: string[], args: (string | number)[]) {
	// q: words to find in the place or the story; every word must match.
	const words = clean(url.searchParams.get("q"))
		.slice(0, 80)
		.split(" ")
		.filter(Boolean)
		.slice(0, 5);
	for (const word of words) {
		const like = `%${word.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
		where.push("(place LIKE ? ESCAPE '\\' OR body LIKE ? ESCAPE '\\')");
		args.push(like, like);
	}

	// media: any | photo | video
	const kind = url.searchParams.get("media");
	if (kind === "any")
		where.push("EXISTS (SELECT 1 FROM media m WHERE m.post_id = posts.id)");
	if (kind === "photo" || kind === "video") {
		where.push(
			"EXISTS (SELECT 1 FROM media m WHERE m.post_id = posts.id AND m.kind = ?)",
		);
		args.push(kind === "photo" ? "image" : "video");
	}

	// tag (repeatable): posts with at least one of the chosen tags.
	const tagFilter = [
		...new Set(
			url.searchParams
				.getAll("tag")
				.map((t) => t.toLowerCase().trim())
				.filter(Boolean),
		),
	].slice(0, 10);
	if (tagFilter.length > 0) {
		where.push(
			`EXISTS (SELECT 1 FROM post_tags t WHERE t.post_id = posts.id AND t.tag IN (${tagFilter.map(() => "?").join(",")}))`,
		);
		args.push(...tagFilter);
	}

	// since: 1d | 7d | 30d. The timeline never reaches back further than 30 days.
	const days =
		{ "1d": 1, "7d": 7, "30d": 30 }[url.searchParams.get("since") ?? ""] ?? 30;
	where.push("created_at > ?");
	args.push(Date.now() - days * 86_400_000);
}

/** The device hash of whoever is asking, if they sent a valid device id. */
async function viewerOf(request: Request, env: Env) {
	const device = request.headers.get("X-Chill6-Device") ?? "";
	return /^[0-9a-f-]{36}$/i.test(device)
		? hash(env.HASH_SALT, `device:${device}`)
		: null;
}

function clean(value: unknown) {
	return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

/**
 * Optional map pin: both missing/null means no pin, otherwise two finite WGS84 numbers.
 * Rounded to 6 decimals (~10 cm). Returns undefined when the input is invalid.
 */
function checkPin(lat: unknown, lng: unknown) {
	if (lat == null && lng == null) return { lat: null, lng: null };
	if (
		typeof lat !== "number" ||
		typeof lng !== "number" ||
		!Number.isFinite(lat) ||
		!Number.isFinite(lng) ||
		Math.abs(lat) > 90 ||
		Math.abs(lng) > 180
	)
		return undefined;
	const round = (n: number) => Math.round(n * 1e6) / 1e6;
	return { lat: round(lat), lng: round(lng) };
}

/** Like clean, but keeps line breaks (at most one empty line in a row). */
function cleanBody(value: unknown) {
	if (typeof value !== "string") return "";
	return value
		.replace(/\r\n?/g, "\n")
		.replace(/[^\S\n]+/g, " ")
		.replace(/ *\n */g, "\n")
		.replace(/\n{3,}/g, "\n\n")
		.trim();
}

/** Keep personal data and spam out: phone numbers, e-mail addresses and links. */
function blockedContent(text: string) {
	const digits = text.replace(/[\s.\-()]/g, "");
	if (/(\+?62|0)8\d{7,11}/.test(digits)) return "Jangan tulis nomor telepon.";
	if (/[^\s@]+@[^\s@]+\.[a-z]{2,}/i.test(text))
		return "Jangan tulis alamat e-mail.";
	if (
		/https?:\/\/|www\.|\b[a-z0-9-]+\.(com|id|net|org|co|me|ly|io)\b/i.test(text)
	)
		return "Tautan tidak boleh.";
	return null;
}

/** Cloudflare Turnstile: the browser's one-time token must verify against our secret. */
async function humanCheck(secret: string, token: unknown, ip: string) {
	if (
		!secret ||
		typeof token !== "string" ||
		token.length === 0 ||
		token.length > 2048
	)
		return false;
	const form = new FormData();
	form.append("secret", secret);
	form.append("response", token);
	form.append("remoteip", ip);
	const res = await fetch(
		"https://challenges.cloudflare.com/turnstile/v0/siteverify",
		{ method: "POST", body: form },
	);
	const out = await res.json<{ success: boolean }>();
	return out.success === true;
}

async function hash(salt: string, value: string) {
	const bytes = await crypto.subtle.digest(
		"SHA-256",
		new TextEncoder().encode(`${salt}:${value}`),
	);
	return [...new Uint8Array(bytes)]
		.map((b) => b.toString(16).padStart(2, "0"))
		.join("");
}

/** Same device, same pseudonym: e.g. "kucing-oranye-27". */
function handleFor(authorHash: string) {
	const n = Number.parseInt(authorHash.slice(0, 8), 16);
	return `${ADJECTIVES[n % 16]}-${NOUNS[(n >>> 4) % 16]}-${(n >>> 8) % 100}`;
}
