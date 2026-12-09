import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = new URL("../src/stories/", import.meta.url);
const output = process.argv[2];
if (output) mkdirSync(output, { recursive: true });
for (const entry of readdirSync(new URL("content/", root), { withFileTypes: true })) {
	if (!entry.isDirectory()) continue;
	const file = new URL(`content/${entry.name}/story.json`, root);
	const story = JSON.parse(readFileSync(file, "utf8"));
	if (!["chat", "driver", "kasir"].includes(story.engine)) {
		throw new Error(`Unknown story engine: ${story.engine}`);
	}
	console.log(`\n${entry.name} (${story.engine})`);
	execFileSync(process.execPath, [
		new URL(`engines/${story.engine}/validate.mjs`, root).pathname,
		file.pathname,
		...(output ? [resolve(output, `${entry.name}.json`)] : []),
	], { stdio: "inherit" });
}
