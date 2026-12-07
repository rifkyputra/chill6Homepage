import { createFileRoute } from "@tanstack/react-router";
import { StoryFrame } from "@/components/story-frame";

export const Route = createFileRoute("/cerita/")({
	component: () => <StoryFrame />,
	head: () => ({ meta: [{ title: "Cerita · chill6" }] }),
});
