import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { STORIES } from "@/lib/catalog";
import { loadStory } from "@/stories/load-story";

export function StoryPlayer({ slug }: { slug: string }) {
	const selected = STORIES.find((story) => story.slug === slug);
	const host = useRef<HTMLDivElement>(null);
	const [state, setState] = useState<"loading" | "ready" | "error">("loading");
	const [attempt, setAttempt] = useState(0);

	useEffect(() => {
		const element = host.current;
		if (!element || !selected) return;
		const root = element.shadowRoot ?? element.attachShadow({ mode: "open" });
		let cancelled = false;
		let dispose: (() => void) | undefined;
		setState("loading");
		loadStory(slug).then(({ story, mount }) => {
			if (cancelled) return;
			dispose = mount(root, story);
			setState("ready");
		}).catch((error: unknown) => {
			if (cancelled) return;
			console.error("Unable to open story", error);
			root.replaceChildren();
			setState("error");
		});
		return () => {
			cancelled = true;
			dispose?.();
			root.replaceChildren();
		};
	}, [slug, selected, attempt]);

	return (
		<section className="mx-auto max-w-6xl px-3 pt-3">
			<div className="mb-3 flex flex-wrap items-center justify-between gap-3 px-1">
				<h1 className="font-black text-xl tracking-[-0.04em]">
					{selected?.title ?? "Cerita tidak ditemukan"}
				</h1>
				<Link to="/cerita" className="inline-flex min-h-11 items-center font-mono text-sm underline underline-offset-4">
					← Semua cerita
				</Link>
			</div>
			{!selected ? (
				<p className="py-8 text-ink-500">Cerita ini tidak ada. Pilih cerita lain dari daftar.</p>
			) : (
				<>
					{state === "loading" && <p role="status" className="py-8 text-ink-500">Membuka cerita…</p>}
					{state === "error" && (
						<div role="alert" className="rounded-panel bg-ink-900 p-6">
							<p>Cerita belum bisa dibuka. Periksa koneksi, lalu coba lagi.</p>
							<button type="button" onClick={() => setAttempt((value) => value + 1)} className="mt-4 min-h-11 rounded-control bg-sun px-4 font-bold text-night">
								Coba lagi
							</button>
						</div>
					)}
					<div ref={host} data-story-player={slug} className="block overflow-hidden rounded-panel [--story-height:max(560px,calc(100svh-10rem))]" />
				</>
			)}
		</section>
	);
}
