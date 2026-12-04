/**
 * Media attachments. The browser compresses first (WebP/JPEG photos, 720p H.264 MP4 video),
 * then uploads each file here; posts reference them by id.
 * Files are only served while attached to a visible post, so unattached uploads are useless
 * to anyone abusing the endpoint, and the daily cron deletes them.
 */

export const MAX_MEDIA_PER_POST = 4;
export const MAX_VIDEO_SECONDS = 120;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_VIDEO_BYTES = 95 * 1024 * 1024; // under the 100 MB Worker request limit
const UPLOADS_PER_HOUR = 30;
const ORPHAN_TTL_MS = 24 * 3_600_000;

const TYPES: Record<string, "image" | "video"> = {
	"image/webp": "image",
	"image/jpeg": "image",
	"video/mp4": "video",
};

export interface MediaEnv {
	DB: D1Database;
	MEDIA: R2Bucket;
}

export type MediaItem = {
	id: string;
	kind: "image" | "video";
	width: number;
	height: number;
};

type Fail = (status: number, message: string) => Response;

/** POST /media: raw file body, Content-Type, X-Media-Width/Height. */
export async function upload(
	request: Request,
	env: MediaEnv,
	author: string,
	ipHash: string,
	json: (data: unknown, status?: number) => Response,
	fail: Fail,
) {
	const mime = (request.headers.get("Content-Type") ?? "").split(";")[0].trim();
	const kind = TYPES[mime];
	if (!kind)
		return fail(415, "Format tidak didukung. Pakai foto atau video MP4.");

	const size = Number(request.headers.get("Content-Length"));
	const max = kind === "image" ? MAX_IMAGE_BYTES : MAX_VIDEO_BYTES;
	if (!Number.isFinite(size) || size <= 0)
		return fail(411, "Ukuran file tidak diketahui.");
	if (size > max) return fail(413, "File terlalu besar setelah dikompres.");

	const width = Number(request.headers.get("X-Media-Width"));
	const height = Number(request.headers.get("X-Media-Height"));
	if (![width, height].every((n) => Number.isInteger(n) && n > 0 && n <= 8192))
		return fail(400, "Ukuran gambar tidak valid.");

	const now = Date.now();
	const recent = await env.DB.prepare(
		"SELECT COUNT(*) AS n FROM media WHERE ip_hash = ?1 AND created_at > ?2",
	)
		.bind(ipHash, now - 3_600_000)
		.first<{ n: number }>();
	if ((recent?.n ?? 0) >= UPLOADS_PER_HOUR)
		return fail(429, "Terlalu banyak unggahan. Coba lagi nanti.");

	if (!request.body) return fail(400, "File kosong.");
	const id = crypto.randomUUID();
	const key = `m/${id}`;
	await env.MEDIA.put(key, request.body, {
		httpMetadata: { contentType: mime },
	});

	// Check what actually arrived: real file type, and video length from the MP4 header.
	const head = await env.MEDIA.get(key, {
		range: { offset: 0, length: 2 * 1024 * 1024 },
	});
	const bytes = new Uint8Array(
		head ? await head.arrayBuffer() : new ArrayBuffer(0),
	);
	let duration: number | null = null;
	let problem: string | null = null;
	if (!sniff(bytes, mime)) problem = "Isi file tidak sesuai formatnya.";
	if (!problem && kind === "video") {
		duration = mp4Duration(bytes);
		if (duration === null) problem = "Video tidak bisa dibaca.";
		else if (duration > MAX_VIDEO_SECONDS + 1)
			problem = `Video maksimal ${MAX_VIDEO_SECONDS / 60} menit.`;
	}
	if (problem) {
		await env.MEDIA.delete(key);
		return fail(400, problem);
	}

	await env.DB.prepare(
		`INSERT INTO media (id, author, ip_hash, kind, mime, size, width, height, duration, created_at)
		 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`,
	)
		.bind(id, author, ipHash, kind, mime, size, width, height, duration, now)
		.run();
	return json({ media: { id, kind, width, height } satisfies MediaItem }, 201);
}

/** Checks the ids are this author's unattached uploads. */
export async function ownsUnattached(
	env: MediaEnv,
	author: string,
	ids: string[],
) {
	if (ids.length === 0) return true;
	const marks = ids.map((_, i) => `?${i + 2}`).join(",");
	const row = await env.DB.prepare(
		`SELECT COUNT(*) AS n FROM media WHERE author = ?1 AND post_id IS NULL AND id IN (${marks})`,
	)
		.bind(author, ...ids)
		.first<{ n: number }>();
	return row?.n === ids.length;
}

export function attach(env: MediaEnv, postId: number, ids: string[]) {
	return env.DB.batch(
		ids.map((id, position) =>
			env.DB.prepare(
				"UPDATE media SET post_id = ?1, position = ?2 WHERE id = ?3",
			).bind(postId, position, id),
		),
	);
}

export async function mediaFor(env: MediaEnv, postIds: number[]) {
	const byPost = new Map<number, MediaItem[]>();
	if (postIds.length === 0) return byPost;
	const marks = postIds.map((_, i) => `?${i + 1}`).join(",");
	const { results } = await env.DB.prepare(
		`SELECT id, post_id AS postId, kind, width, height FROM media
		 WHERE post_id IN (${marks}) ORDER BY post_id, position`,
	)
		.bind(...postIds)
		.all<MediaItem & { postId: number }>();
	for (const { postId, ...item } of results) {
		byPost.set(postId, [...(byPost.get(postId) ?? []), item]);
	}
	return byPost;
}

/** GET /media/:id, with Range support so videos can seek. */
export async function serve(
	request: Request,
	env: MediaEnv,
	id: string,
	fail: Fail,
) {
	const row = await env.DB.prepare(
		`SELECT m.mime FROM media m JOIN posts p ON p.id = m.post_id
		 WHERE m.id = ?1 AND p.hidden = 0`,
	)
		.bind(id)
		.first<{ mime: string }>();
	if (!row) return fail(404, "Tidak ditemukan.");

	const object = await env.MEDIA.get(`m/${id}`, { range: request.headers });
	if (!object) return fail(404, "Tidak ditemukan.");

	const headers = new Headers();
	object.writeHttpMetadata(headers);
	headers.set("Content-Type", row.mime);
	headers.set("ETag", object.httpEtag);
	headers.set("Accept-Ranges", "bytes");
	headers.set("Cache-Control", "public, max-age=3600");
	headers.set("X-Content-Type-Options", "nosniff");
	headers.set("Access-Control-Allow-Origin", "*");

	const range = object.range as
		| { offset?: number; length?: number }
		| undefined;
	if (request.headers.has("Range") && range) {
		const offset = range.offset ?? 0;
		const length = range.length ?? object.size - offset;
		headers.set(
			"Content-Range",
			`bytes ${offset}-${offset + length - 1}/${object.size}`,
		);
		headers.set("Content-Length", String(length));
		return new Response(object.body, { status: 206, headers });
	}
	headers.set("Content-Length", String(object.size));
	return new Response(object.body, { headers });
}

/** Daily cron: delete uploads that never got attached to a post. */
export async function deleteOrphans(env: MediaEnv) {
	const { results } = await env.DB.prepare(
		"SELECT id FROM media WHERE post_id IS NULL AND created_at < ?1 LIMIT 1000",
	)
		.bind(Date.now() - ORPHAN_TTL_MS)
		.all<{ id: string }>();
	if (results.length === 0) return;
	await env.MEDIA.delete(results.map((r) => `m/${r.id}`));
	const marks = results.map((_, i) => `?${i + 1}`).join(",");
	await env.DB.prepare(`DELETE FROM media WHERE id IN (${marks})`)
		.bind(...results.map((r) => r.id))
		.run();
}

function sniff(b: Uint8Array, mime: string) {
	const ascii = (from: number, to: number) =>
		String.fromCharCode(...b.subarray(from, to));
	if (mime === "image/jpeg")
		return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
	if (mime === "image/webp")
		return ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP";
	if (mime === "video/mp4") return ascii(4, 8) === "ftyp";
	return false;
}

/** Reads moov > mvhd from the start of a fast-start MP4; null if not found there. */
function mp4Duration(b: Uint8Array) {
	const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
	const type = (at: number) =>
		String.fromCharCode(...b.subarray(at + 4, at + 8));
	const find = (from: number, to: number, want: string): number | null => {
		let at = from;
		while (at + 8 <= to) {
			let size = view.getUint32(at);
			if (size === 1 && at + 16 <= to) size = Number(view.getBigUint64(at + 8));
			if (size < 8) return null;
			if (type(at) === want) return at;
			at += size;
		}
		return null;
	};
	const moov = find(0, b.length, "moov");
	if (moov === null) return null;
	const moovEnd = Math.min(b.length, moov + view.getUint32(moov));
	const mvhd = find(moov + 8, moovEnd, "mvhd");
	if (mvhd === null || mvhd + 40 > b.length) return null;
	const version = b[mvhd + 8];
	const timescale = view.getUint32(mvhd + (version === 1 ? 28 : 20));
	const duration =
		version === 1
			? Number(view.getBigUint64(mvhd + 32))
			: view.getUint32(mvhd + 24);
	return timescale > 0 ? duration / timescale : null;
}
