import { bindings, defineConfig } from "cf/config";

export default defineConfig({
	worker: {
		name: "chill6-ulasan-api",
		compatibilityDate: "2026-11-27",
		entrypoint: "src/index.ts",
		domains: ["api.chill6.space"],
		env: {
			DB: bindings.d1({
				name: "chill6-ulasan",
				id: "5442d7b0-ed35-406d-b795-686a5e4ba48f",
			}),
		},
	},
});
