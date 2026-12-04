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
	media: MediaItem[];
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
	since: "" | "1d" | "7d" | "30d";
}

export function listPosts(filters: Filters, before?: number) {
	const params = new URLSearchParams();
	if (filters.q.trim()) params.set("q", filters.q.trim());
	if (filters.media) params.set("media", filters.media);
	if (filters.since) params.set("since", filters.since);
	if (before) params.set("before", String(before));
	const query = params.toString();
	return call<{ posts: Post[]; next: number | null }>(
		`/posts${query ? `?${query}` : ""}`,
	);
}

export function createPost(
	place: string,
	body: string,
	token: string,
	media: string[],
) {
	return call<{ post: Post }>("/posts", {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			"X-Chill6-Device": deviceId(),
		},
		body: JSON.stringify({ place, body, token, media }),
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
