import { readFileSync } from "node:fs";
import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig(({ command, mode }) => {
	// Load env file based on `mode` in the current working directory.
	// Set the third parameter to '' to load all env regardless of the `VITE_` prefix.
	const env = loadEnv(mode, process.cwd(), "");
	const journalApiOrigins = [
		"https://journal-api.chill6.space",
		"https://journal-api-staging.chill6.space",
		...(env.VITE_JOURNAL_API_URL
			? [new URL(env.VITE_JOURNAL_API_URL, "https://chill6.space").origin]
			: []),
	];
	// Build a self-contained matcher: Workbox serializes it into the worker.
	// Include overrides, local API paths and the journal page itself.
	const privateUrlPattern = new RegExp(
		`^(?:${journalApiOrigins
			.map((origin) => origin.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
			.join("|")})(?:/|$)|^https?://[^/]+/(?:api/auth|v1|media|jurnal(?:\\.html)?)(?:[/?#]|$)`,
	);

	return {
		build: {
			rollupOptions: {
				input: {
					index: path.resolve(__dirname, "index.html"),
					lounge: path.resolve(__dirname, "lounge.html"),
				},
			},
		},
		plugins: [
			{
				name: "lounge-push-worker",
				configureServer(server) {
					server.middlewares.use("/push-sw.js", (_request, response) => {
						response.setHeader("Content-Type", "application/javascript");
						response.end(readFileSync(new URL("./src/lounge/push-sw.js", import.meta.url)));
					});
				},
				generateBundle() {
					this.emitFile({
						type: "asset",
						fileName: "push-sw.js",
						source: readFileSync(new URL("./src/lounge/push-sw.js", import.meta.url), "utf8"),
					});
				},
			},
			tailwindcss(),
			tanstackRouter({}),
			react(),
			VitePWA({
				registerType: "autoUpdate",
				manifest: {
					name: "chill6",
					short_name: "chill6",
					description: "Top-up, cerita, games, ulasan tempat, dan Lounge dengan jurnal pribadi.",
					theme_color: "#141212",
					background_color: "#141212",
				},
				pwaAssets: { disabled: false, config: true },
				workbox: {
					importScripts: ["/push-sw.js"],
					globPatterns: ["**/*.{js,css,html,svg,png,jpg,jpeg,webp,avif,gif,mp3,ogg,m4a,wav,webmanifest}"],
					// Public shell assets may be offline; private pages/data may not.
					globIgnores: [
						"**/jurnal.html",
						"**/jurnal/**",
						"**/api/**",
						"**/v1/**",
						"**/media/**",
						// MapLibre (~1 MB): fetched only when /ulasan shows a map.
						"**/ulasan-map-*",
						// Load the 3D island only when Lounge is opened.
						"**/lounge*",
					],
					navigateFallbackDenylist: [
						/^\/jurnal(?:\.html)?(?:[/?]|$)/,
						/^\/lounge(?:\.html)?(?:[/?]|$)/,
						/^\/(?:api\/auth|v1|media)(?:[/?]|$)/,
					],
					runtimeCaching: (
						["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"] as const
					).map((method) => ({
						urlPattern: privateUrlPattern,
						method,
						handler: "NetworkOnly" as const,
						options: {
							fetchOptions: {
								cache: "no-store" as const,
								referrerPolicy: "no-referrer" as const,
							},
						},
					})),
				},
				devOptions: { enabled: true },
			}),
		],
		resolve: {
			alias: {
				"@": path.resolve(__dirname, "./src"),
			},
		},
	};
});
