import { createFileRoute } from "@tanstack/react-router";
import { StoryPlayer } from "@/components/story-player";
import { STORIES } from "@/lib/catalog";

export const Route = createFileRoute("/cerita/$slug")({
	component: StorySlug,
	head: ({ params }) => {
		const story = STORIES.find((s) => s.slug === params.slug);
		return { meta: [{ title: `${story?.title ?? "Cerita"} · chill6` }] };
	},
});

function StorySlug() {
	const { slug } = Route.useParams();
	return <StoryPlayer key={slug} slug={slug} />;
}
