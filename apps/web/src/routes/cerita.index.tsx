import { createFileRoute, Link } from "@tanstack/react-router";
import { RollText } from "@/components/roll-text";
import { STORIES } from "@/lib/catalog";

export const Route = createFileRoute("/cerita/")({
	component: StoryLibrary,
	head: () => ({ meta: [{ title: "Cerita · chill6" }] }),
});

function StoryLibrary() {
	return (
		<section className="mx-auto max-w-6xl px-3 py-6">
			<div className="rounded-panel bg-ink-900 p-6 sm:p-8">
				<p className="mb-3 font-mono text-coral text-xs">( cerita interaktif )</p>
				<h1 className="font-black text-4xl tracking-[-0.05em] sm:text-6xl">Kamu pilih jalannya.</h1>
				<p className="mt-4 max-w-xl text-ink-500">Main langsung di chill6, tanpa akun. Pilihan dan akhir yang kamu temukan tersimpan di browser ini.</p>
				<div className="mt-8 divide-y divide-ink-700">
					{STORIES.map((story, index) => (
						<Link
							key={story.slug}
							to="/cerita/$slug"
							params={{ slug: story.slug }}
							className="group flex min-h-24 items-center justify-between gap-4 py-6 transition-colors hover:text-coral"
						>
							<div className="flex items-center gap-4 sm:gap-8">
								<span className="font-mono text-ink-500 text-xs">{String(index + 1).padStart(2, "0")}</span>
								<div>
									<h2 className="font-bold text-2xl tracking-tight sm:text-3xl">{story.title}</h2>
									<p className="mt-2 font-mono text-ink-500 text-xs">{story.meta}</p>
								</div>
							</div>
							<span className="font-mono text-sm"><RollText>Main →</RollText></span>
						</Link>
					))}
				</div>
			</div>
		</section>
	);
}
