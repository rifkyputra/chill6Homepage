const API = import.meta.env.VITE_ULASAN_API ?? "https://api.chill6.space";
const DEVICE_KEY = "chill6.device";

export interface Post {
	id: number;
	handle: string;
	place: string;
	body: string;
	createdAt: number;
}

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

export function listPosts(before?: number) {
	return call<{ posts: Post[]; next: number | null }>(
		`/posts${before ? `?before=${before}` : ""}`,
	);
}

export function createPost(place: string, body: string, token: string) {
	return call<{ post: Post }>("/posts", {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			"X-Chill6-Device": deviceId(),
		},
		body: JSON.stringify({ place, body, token }),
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
