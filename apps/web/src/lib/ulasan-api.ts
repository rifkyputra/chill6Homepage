const API = import.meta.env.VITE_ULASAN_API ?? "https://api.chill6.space";
const DEVICE_KEY = "chill6.device";

export interface MediaItem {
	id: string;
	kind: "image" | "video";
	width: number;
	height: number;
}

export interface Post {
	id: number;
	handle: string;
	place: string;
	body: string;
	createdAt: number;
	/** Map pin of the place; null (or missing from older servers) without a pin. */
	lat?: number | null;
	lng?: number | null;
	media: MediaItem[];
	tags: string[];
	reactions: Reactions;
}

export const REACTIONS = [
	{ kind: "setuju", emoji: "👍", label: "Setuju" },
	{ kind: "suka", emoji: "❤️", label: "Suka" },
	{ kind: "lucu", emoji: "😂", label: "Lucu" },
	{ kind: "wah", emoji: "😮", label: "Wah" },
	{ kind: "sedih", emoji: "😢", label: "Sedih" },
	{ kind: "kesal", emoji: "😡", label: "Kesal" },
	{ kind: "mantap", emoji: "🔥", label: "Mantap" },
] as const;
export type ReactionKind = (typeof REACTIONS)[number]["kind"];
export interface Reactions {
	counts: Partial<Record<ReactionKind, number>>;
	mine: ReactionKind[];
}

export const MAX_TAGS = 6;
export const SUGGESTED_TAGS = [
	"kuliner",
	"kafe",
	"transportasi",
	"taman",
	"belanja",
	"hiburan",
	"kesehatan",
	"layanan publik",
	"kerja",
	"lainnya",
];

/** Same rules as the server: lowercase, letters/digits/space/dash, 2–24 chars. */
export function normaliseTag(raw: string) {
	const tag = raw
		.toLowerCase()
		.replace(/^#+/, "")
		.replace(/[^\p{L}\p{N} -]/gu, "")
		.replace(/\s+/g, " ")
		.trim();
	return tag.length >= 2 && tag.length <= 24 ? tag : null;
}

export const mediaUrl = (id: string) => `${API}/media/${id}`;

/** Random id kept on this device so the same person keeps the same pseudonym. */
function deviceId() {
	let id = localStorage.getItem(DEVICE_KEY);
	if (!id) {
		id = crypto.randomUUID();
		localStorage.setItem(DEVICE_KEY, id);
	}
	return id;
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
	let res: Response;
	try {
		res = await fetch(`${API}${path}`, init);
	} catch {
		throw new Error("Tidak bisa terhubung. Cek koneksi internetmu.");
	}
	const data = await res.json().catch(() => ({}));
	if (!res.ok) throw new Error(data.error ?? "Terjadi kesalahan. Coba lagi.");
	return data as T;
}

export interface Filters {
	q: string;
	media: "" | "any" | "photo" | "video";
	since: "1d" | "7d" | "30d";
	tags: string[];
	sort: "new" | "old" | "top";
}

function filterParams(filters: Filters) {
	const params = new URLSearchParams();
	if (filters.q.trim()) params.set("q", filters.q.trim());
	if (filters.media) params.set("media", filters.media);
	params.set("since", filters.since);
	for (const tag of filters.tags) params.append("tag", tag);
	return params;
}

export function listPosts(filters: Filters, before?: number) {
	const params = filterParams(filters);
	if (filters.sort !== "new") params.set("sort", filters.sort);
	if (before) params.set("cursor", String(before));
	const query = params.toString();
	return call<{ posts: Post[]; next: number | null }>(
		`/posts${query ? `?${query}` : ""}`,
		{ headers: { "X-Chill6-Device": deviceId() } },
	);
}

export interface Pin {
	lat: number;
	lng: number;
}

export interface PlaceHit extends Pin {
	name: string;
	/** Street, district and city, for telling hits apart. */
	area: string;
}

/**
 * Place search on OpenStreetMap data through Photon (photon.komoot.io), limited to Indonesia.
 * Only the typed text leaves the browser; no device id or location.
 */
export async function searchPlaces(q: string, signal?: AbortSignal) {
	const params = new URLSearchParams({
		q,
		limit: "6",
		bbox: "94,-11.5,141.5,6.5",
	});
	const res = await fetch(`https://photon.komoot.io/api/?${params}`, {
		signal,
		referrerPolicy: "no-referrer",
	});
	if (!res.ok) throw new Error("Pencarian tempat gagal.");
	const data = (await res.json()) as {
		features: {
			properties: Record<string, string | undefined>;
			geometry: { coordinates: [number, number] };
		}[];
	};
	const seen = new Set<string>();
	return data.features.flatMap((f): PlaceHit[] => {
		const p = f.properties;
		const name = p.name ?? p.street;
		if (!name) return [];
		const area = [p.street !== name ? p.street : undefined, p.district, p.city]
			.filter(Boolean)
			.join(", ");
		const key = `${name}|${area}`;
		if (seen.has(key)) return [];
		seen.add(key);
		const [lng, lat] = f.geometry.coordinates;
		return [{ name: name.slice(0, 80), area, lat, lng }];
	});
}

/** A pinned review on the map; the full post may not be loaded in the timeline. */
export interface MapPin extends Pin {
	id: number;
	place: string;
	excerpt: string;
}

/** Every pinned review matching the timeline filters (not only the loaded pages). */
export function listPins(filters: Filters, signal?: AbortSignal) {
	return call<{ pins: MapPin[] }>(`/pins?${filterParams(filters)}`, { signal });
}

export function createPost(
	place: string,
	body: string,
	token: string,
	media: string[],
	tags: string[],
	pin: Pin | null = null,
) {
	return call<{ post: Post }>("/posts", {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			"X-Chill6-Device": deviceId(),
		},
		body: JSON.stringify({
			place,
			body,
			token,
			media,
			tags,
			lat: pin?.lat ?? null,
			lng: pin?.lng ?? null,
		}),
	});
}

/** Uploads one compressed file; XHR so we can show upload progress. */
export function uploadMedia(
	file: { blob: Blob; width: number; height: number },
	onProgress: (fraction: number) => void,
) {
	return new Promise<MediaItem>((resolve, reject) => {
		const xhr = new XMLHttpRequest();
		xhr.open("POST", `${API}/media`);
		xhr.setRequestHeader("Content-Type", file.blob.type);
		xhr.setRequestHeader("X-Chill6-Device", deviceId());
		xhr.setRequestHeader("X-Media-Width", String(file.width));
		xhr.setRequestHeader("X-Media-Height", String(file.height));
		xhr.upload.onprogress = (e) => {
			if (e.lengthComputable) onProgress(e.loaded / e.total);
		};
		xhr.onload = () => {
			let data: { media?: MediaItem; error?: string } = {};
			try {
				data = JSON.parse(xhr.responseText);
			} catch {}
			if (xhr.status >= 200 && xhr.status < 300 && data.media)
				resolve(data.media);
			else reject(new Error(data.error ?? "Unggahan gagal. Coba lagi."));
		};
		xhr.onerror = () =>
			reject(new Error("Tidak bisa terhubung. Cek koneksi internetmu."));
		xhr.send(file.blob);
	});
}

export function reactTo(id: number, kind: ReactionKind) {
	return call<{ reactions: Reactions }>(`/posts/${id}/reactions`, {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			"X-Chill6-Device": deviceId(),
		},
		body: JSON.stringify({ kind }),
	});
}

export function popularTags(prefix = "", limit = 12) {
	const params = new URLSearchParams({ limit: String(limit) });
	if (prefix) params.set("q", prefix);
	return call<{ tags: { tag: string; n: number }[] }>(`/tags?${params}`);
}

export function reportPost(id: number) {
	return call<{ ok: true }>(`/posts/${id}/report`, { method: "POST" });
}

export function timeAgo(ms: number) {
	const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
	if (s < 60) return "baru saja";
	const m = Math.round(s / 60);
	if (m < 60) return `${m} menit`;
	const h = Math.round(m / 60);
	if (h < 24) return `${h} jam`;
	const d = Math.round(h / 24);
	if (d < 30) return `${d} hari`;
	return new Date(ms).toLocaleDateString("id-ID", {
		day: "numeric",
		month: "short",
		year: "numeric",
	});
}
