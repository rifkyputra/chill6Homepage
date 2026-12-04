import { ImagePlus } from "lucide-react";
import { useEffect, useRef } from "react";
import { compress, MediaError } from "@/lib/compress";
import { type MediaItem, uploadMedia } from "@/lib/ulasan-api";

export const MAX_ATTACHMENTS = 4;

export type Attachment = {
	key: string;
	preview: string;
	kind: "image" | "video";
	state: "compressing" | "uploading" | "ready" | "error";
	progress: number;
	media?: MediaItem;
	error?: string;
};

type Update = (fn: (list: Attachment[]) => Attachment[]) => void;

/**
 * Picks up to 4 photos/videos; each is compressed and uploaded right away,
 * so posting only sends the media ids.
 */
export function MediaPicker({
	items,
	update,
	disabled,
}: {
	items: Attachment[];
	update: Update;
	disabled: boolean;
}) {
	const input = useRef<HTMLInputElement>(null);
	const left = MAX_ATTACHMENTS - items.length;

	// Free object URLs when the picker goes away.
	const urls = useRef(new Set<string>());
	useEffect(() => {
		const all = urls.current;
		return () => {
			for (const u of all) URL.revokeObjectURL(u);
		};
	}, []);

	function patch(key: string, change: Partial<Attachment>) {
		update((list) =>
			list.map((a) => (a.key === key ? { ...a, ...change } : a)),
		);
	}

	async function process(file: File, key: string) {
		try {
			const out = await compress(file, (p) => patch(key, { progress: p }));
			patch(key, { state: "uploading", progress: 0 });
			const media = await uploadMedia(out, (p) => patch(key, { progress: p }));
			patch(key, { state: "ready", progress: 1, media });
		} catch (e) {
			patch(key, {
				state: "error",
				error:
					e instanceof MediaError || e instanceof Error
						? e.message
						: "Gagal diproses.",
			});
		}
	}

	function pick(files: FileList | null) {
		if (!files) return;
		const chosen = Array.from(files).slice(0, left);
		const added: Attachment[] = chosen.map((file) => {
			const preview = URL.createObjectURL(file);
			urls.current.add(preview);
			return {
				key: crypto.randomUUID(),
				preview,
				kind: file.type.startsWith("video/") ? "video" : "image",
				state: "compressing",
				progress: 0,
			};
		});
		update((list) => [...list, ...added]);
		chosen.forEach((file, i) => {
			process(file, added[i].key);
		});
		if (input.current) input.current.value = "";
	}

	function remove(key: string) {
		update((list) => list.filter((a) => a.key !== key));
	}

	return (
		<div className="flex flex-col gap-2">
			<div className="flex items-baseline justify-between text-sm">
				<span className="font-semibold">Foto atau video</span>
				<span className="font-mono text-ink-500 text-xs">
					{items.length}/{MAX_ATTACHMENTS}
				</span>
			</div>
			{items.length > 0 && (
				<ul className="grid grid-cols-4 gap-2">
					{items.map((a) => (
						<li
							key={a.key}
							className="relative aspect-square overflow-hidden rounded-control bg-ink-800"
						>
							{a.kind === "image" ? (
								<img
									src={a.preview}
									alt=""
									className="h-full w-full object-cover"
								/>
							) : (
								<video
									src={a.preview}
									muted
									playsInline
									preload="metadata"
									className="h-full w-full object-cover"
								/>
							)}
							{a.state !== "ready" && (
								<span
									className={`absolute inset-0 flex items-center justify-center p-1 text-center font-mono text-[11px] leading-tight ${a.state === "error" ? "bg-coral/85 text-ink-950" : "bg-ink-950/70"}`}
									title={a.error}
								>
									{a.state === "error"
										? "Gagal"
										: `${a.state === "compressing" ? "Kompres" : "Unggah"} ${Math.round(a.progress * 100)}%`}
								</span>
							)}
							<button
								type="button"
								onClick={() => remove(a.key)}
								aria-label="Hapus lampiran"
								className="absolute top-1 right-1 flex h-6 w-6 items-center justify-center rounded-full bg-ink-950/80 text-sm leading-none"
							>
								×
							</button>
						</li>
					))}
				</ul>
			)}
			{items.some((a) => a.state === "error") && (
				<p className="text-coral text-xs">
					{items.find((a) => a.state === "error")?.error} Hapus lampiran yang
					gagal untuk lanjut.
				</p>
			)}
			{left > 0 && (
				<label className="inline-flex h-9 w-fit cursor-pointer items-center rounded-control bg-ink-800 px-3.5 font-semibold text-sm has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-sun">
					<ImagePlus aria-hidden="true" className="mr-2 h-[18px] w-[18px]" />
					Tambah foto/video
					<input
						ref={input}
						type="file"
						accept="image/*,video/*"
						multiple
						disabled={disabled}
						onChange={(e) => pick(e.target.files)}
						className="sr-only"
					/>
				</label>
			)}
			<p className="text-ink-500 text-xs">
				Maks {MAX_ATTACHMENTS} file, masing-masing 100 MB, video sampai 2 menit.
				Dikompres di perangkatmu sebelum diunggah.
			</p>
		</div>
	);
}
