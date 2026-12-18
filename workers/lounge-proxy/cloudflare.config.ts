import { bindings, defineConfig, triggers } from "cf/config";

// chill6.space/lounge/* -> the worldkit Lounge on sumo (127.0.0.1:3110), through the `lounge` tunnel via Workers VPC.
// The Lounge has no public hostname of its own.
export default defineConfig({
	worker: {
		name: "chill6-lounge-proxy",
		compatibilityDate: "2026-12-01",
		entrypoint: "src/index.ts",
		workersDev: false,
		triggers: [
			// One wildcard: an exact pattern does not match /lounge?query. src/index.ts passes other /lounge… paths on.
			triggers.fetch({ pattern: "chill6.space/lounge*", zone: "chill6.space" }),
		],
		env: {
			// Workers VPC service `chill6-lounge`: http 127.0.0.1:3110 over tunnel `lounge`.
			LOUNGE: bindings.vpcService({ id: "01a2894c-7926-72e1-bb76-34bfb414b3a0" }),
		},
	},
});
