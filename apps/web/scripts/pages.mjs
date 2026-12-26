// After `vite build`: write one static HTML file per route so GitHub Pages answers
// /topup, /cerita, /games, /ulasan, /lounge and /jurnal with 200 (it serves <route>.html for extensionless paths)
// instead of the 404.html fallback. Each copy gets its own title, description and canonical URL.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";

const SITE = "https://chill6.space";
const PAGES = {
	index: {
		path: "/",
		title: "chill6 · top-up, cerita, games",
		description:
			"Aplikasi premium dan top-up lewat WhatsApp, cerita interaktif, mini games, ulasan tempat tanpa nama, dan Lounge 3D dengan jurnal pribadi.",
	},
	topup: {
		path: "/topup",
		title: "Top-up · chill6",
		description:
			"Apple Music, YouTube Premium, Loklok, Canva Pro, CapCut, pulsa, e-money, token PLN, dan tagihan. Pesan lewat WhatsApp.",
	},
	cerita: {
		path: "/cerita",
		title: "Cerita · chill6",
		description:
			"Cerita interaktif yang kamu pilih jalannya, dibaca langsung di chill6.",
	},
	games: {
		path: "/games",
		title: "Balok Saku, Barista Rush & Refleks · mini games chill6",
		description:
			"Susun balok di Balok Saku, racik kopi di Barista Rush, atau uji Refleks. Main tanpa akun, termasuk saat offline setelah kunjungan pertama.",
	},
	ulasan: {
		path: "/ulasan",
		title: "Ulasan tempat · chill6",
		description:
			"Timeline pengalaman orang di suatu tempat, ditulis tanpa nama, lengkap dengan foto dan video.",
	},
	lounge: {
		path: "/lounge",
		title: "Lounge · chill6",
		description:
			"Jelajahi pulau 3D, sesuaikan karakter dan suasananya, lalu klik karakter untuk membuka jurnal pribadimu.",
		standalone: true,
	},
	jurnal: {
		path: "/jurnal",
		title: "Jurnal pribadi · chill6",
		description:
			"Masuk untuk menulis di buku pribadi atau buku bersama orang yang kamu undang. Draf hanya bisa dibaca penulisnya.",
		private: true,
	},
	404: {
		path: null,
		title: "Halaman tidak ditemukan · chill6",
		description: "Halaman ini tidak ada di chill6.",
	},
};

for (const entry of readdirSync("src/stories/content", { withFileTypes: true })) {
	if (!entry.isDirectory()) continue;
	const story = JSON.parse(readFileSync(`src/stories/content/${entry.name}/story.json`, "utf8"));
	PAGES[`cerita/${entry.name}/index`] = {
		path: `/cerita/${entry.name}`,
		title: `${story.meta.title} · chill6`,
		description: story.meta.description,
	};
	mkdirSync(`dist/cerita/${entry.name}`, { recursive: true });
}

const esc = (s) =>
	s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
const template = readFileSync("dist/index.html", "utf8");

for (const [name, page] of Object.entries(PAGES)) {
	const url = page.path ? SITE + page.path : null;
	const head = [
		`<title>${esc(page.title)}</title>`,
		`<meta name="description" content="${esc(page.description)}" />`,
		`<meta property="og:title" content="${esc(page.title)}" />`,
		`<meta property="og:description" content="${esc(page.description)}" />`,
		`<meta property="og:type" content="website" />`,
		...(url
			? [
					`<link rel="canonical" href="${url}" />`,
					`<meta property="og:url" content="${url}" />`,
				]
			: []),
		...(page.private
			? [`<meta name="robots" content="noindex, nofollow" />`]
			: !url
				? [`<meta name="robots" content="noindex" />`]
				: []),
	].join("\n    ");
	writeFileSync(
		`dist/${name}.html`,
		(page.standalone ? readFileSync(`dist/${name}.html`, "utf8") : template)
			.replace("<title>chill6</title>", head)
			.replace(
				"<head>",
				page.private
					? '<head>\n    <meta name="referrer" content="no-referrer" />'
					: "<head>",
			),
	);
}

writeFileSync(
	"dist/sitemap.xml",
	`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${Object.values(
		PAGES,
	)
		.filter((p) => p.path && !p.private)
		.map((p) => `  <url><loc>${SITE}${p.path}</loc></url>`)
		.join("\n")}\n</urlset>\n`,
);
writeFileSync(
	"dist/robots.txt",
	`User-agent: *\nAllow: /\nSitemap: ${SITE}/sitemap.xml\n`,
);
