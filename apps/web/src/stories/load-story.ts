export type StoryData = {
	id: string;
	engine: string;
	version: number;
	meta: { title: string; description: string };
	[key: string]: unknown;
};

const content = import.meta.glob<StoryData>("./content/*/story.json", {
	import: "default",
});
const assets = import.meta.glob<string>(
	"./content/*/assets/**/*.{svg,png,jpg,jpeg,webp,avif,gif,mp3,ogg,m4a,wav}",
	{ eager: true, query: "?url&no-inline", import: "default" },
);
const engines = import.meta.glob<{
	mount: (root: ShadowRoot, story: StoryData) => () => void;
}>("./engines/*/src/main.js");

export async function loadStory(slug: string) {
	const read = content[`./content/${slug}/story.json`];
	if (!read) throw new Error("Cerita tidak ditemukan.");
	const original = await read();
	const engine = engines[`./engines/${original.engine}/src/main.js`];
	if (!engine) throw new Error("Mesin cerita tidak tersedia.");

	// Resolve against this story's assets; identical filenames in other stories
	// must never substitute a character portrait or ending illustration.
	function withAssets(value: unknown): unknown {
		if (typeof value === "string" && value.startsWith("/")) {
			return assets[`./content/${slug}/assets${value}`] ?? value;
		}
		if (Array.isArray(value)) return value.map(withAssets);
		if (value && typeof value === "object") {
			return Object.fromEntries(
				Object.entries(value).map(([key, item]) => [key, withAssets(item)]),
			);
		}
		return value;
	}

	return {
		story: withAssets(original) as StoryData,
		mount: (await engine()).mount,
	};
}
