import {
	defineConfig,
	minimal2023Preset as preset,
} from "@vite-pwa/assets-generator/config";

// logo.svg is already a full ink tile, so pad the platform icons with the same ink.
const ink = { background: "#141212" };

export default defineConfig({
	headLinkOptions: {
		preset: "2023",
	},
	preset: {
		...preset,
		maskable: { ...preset.maskable, resizeOptions: ink },
		apple: { ...preset.apple, resizeOptions: ink },
	},
	images: ["public/logo.svg"],
});
