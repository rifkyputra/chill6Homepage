import { STORIES, STORIES_URL } from "@/lib/catalog";

// Shows story.chill6.space inside chill6, so readers keep the chill6 header
// and can come back without leaving the site.
export function StoryFrame({ slug }: { slug?: string }) {
	const story = STORIES.find((s) => s.slug === slug);
	const src = story ? `${STORIES_URL}${story.slug}/` : STORIES_URL;

	return (
		<div className="mx-auto max-w-6xl px-3 pt-3">
			<div className="mb-2 flex items-center justify-between gap-3 px-1">
				<h1 className="font-black text-xl tracking-[-0.04em]">
					{story ? story.title : "Cerita"}
				</h1>
				<a
					href={src}
					target="_blank"
					rel="noreferrer"
					className="font-mono text-ink-500 text-xs transition-colors hover:text-paper"
				>
					Buka di tab baru ↗
				</a>
			</div>
			<iframe
				key={src}
				src={src}
				title={story ? `Cerita: ${story.title}` : "Cerita chill6"}
				className="block h-[calc(100svh-9rem)] min-h-[480px] w-full rounded-panel border-0 bg-ink-900"
				allow="fullscreen; clipboard-write"
			/>
		</div>
	);
}
