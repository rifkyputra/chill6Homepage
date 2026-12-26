import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { type Highlight, HighlightRail } from "@/components/highlight-rail";
import { ProductCard } from "@/components/product-card";
import { RollText } from "@/components/roll-text";
import { CATALOG, STORIES } from "@/lib/catalog";

export const Route = createFileRoute("/")({
	component: Home,
});

const HIGHLIGHTS: Highlight[] = [
	{
		tag: "Top-up",
		title: "YouTube Premium",
		meta: "Mulai Rp 20.000/bulan",
		href: "/topup",
		bg: "var(--color-sun)",
		fg: "var(--color-night)",
	},
	{
		tag: "Cerita",
		title: "Kembalian",
		meta: "Meja kasir · 5 akhir",
		href: "/cerita/kembalian",
		bg: "var(--color-coral)",
		fg: "var(--color-night)",
	},
	{
		tag: "Game",
		title: "Balok Saku",
		meta: "Susun balok, hapus garis",
		href: "/games",
		bg: "var(--color-volt)",
		fg: "#f4f4f4",
	},
	{
		tag: "Top-up",
		title: "Apple Music",
		meta: "Rp 30.000 / 3 bulan",
		href: "/topup",
		bg: "var(--color-paper)",
		fg: "var(--color-ink-950)",
	},
	{
		tag: "Cerita",
		title: "Narik Malam",
		meta: "Aplikasi driver · 5 akhir",
		href: "/cerita/narik-malam",
		bg: "var(--color-ink-800)",
		fg: "var(--color-paper)",
	},
	{
		tag: "Top-up",
		title: "Token PLN",
		meta: "Nominal + Rp 2.500",
		href: "/topup",
		bg: "var(--color-sun)",
		fg: "var(--color-night)",
	},
	{
		tag: "Cerita",
		title: "Nomor Tak Dikenal",
		meta: "Chat · 4 akhir",
		href: "/cerita/nomor-tak-dikenal",
		bg: "var(--color-coral)",
		fg: "var(--color-night)",
	},
];

const ROOMS = ["Top-up", "Cerita", "Games", "Ulasan", "Lounge"] as const;
type Room = (typeof ROOMS)[number];

function Home() {
	const [room, setRoom] = useState<Room>("Top-up");

	return (
		<div className="mx-auto max-w-6xl px-3">
			<section className="grid items-end gap-6 px-3 pt-16 pb-4 md:grid-cols-[1fr_auto]">
				<div>
					<h1 className="font-black text-[clamp(72px,16vw,168px)] leading-[0.82] tracking-[-0.075em]">
						chill6
					</h1>
					<p className="mt-2 font-black text-[clamp(28px,6vw,60px)] text-ink-500 leading-[0.9] tracking-[-0.05em]">
						isi ulang, lalu main.
					</p>
				</div>
				<div className="max-w-[32ch]">
					<p className="font-mono text-ink-500 text-xs">
						( ruang publik tanpa akun · jurnal perlu login )
					</p>
					<p className="mt-2 text-ink-500 text-sm leading-relaxed">
						Aplikasi premium dan top-up lewat WhatsApp, cerita yang kamu pilih
						jalannya, mini games, ulasan tempat tanpa nama, dan pulau 3D di Lounge.
					</p>
				</div>
			</section>

			<HighlightRail items={HIGHLIGHTS} />

			<section className="mt-10 rounded-panel bg-ink-900 p-6">
				<SectionHead
					title="Baru di chill6"
					label="( diperbarui tiap minggu )"
				/>
				<div className="grid grid-cols-[repeat(auto-fit,minmax(140px,1fr))] gap-2">
					<NewCard
						kind="Cerita baru"
						title="Nomor Tak Dikenal"
						category="Cerita"
						href={"/cerita/nomor-tak-dikenal"}
					/>
					<NewCard
						kind="Game baru"
						title="Balok Saku"
						category="Games"
						href="/games"
					/>
					<NewCard
						kind="Produk"
						title="Canva Pro"
						category="Top-up"
						href="/topup"
					/>
					<NewCard
						kind="Baru dibuka"
						title="Ulasan tempat"
						category="Ulasan"
						href="/ulasan"
					/>
					<NewCard
						kind="Baru dibuka"
						title="Pulau 3D"
						category="Lounge"
						href="/lounge"
						fullPage
					/>
				</div>
			</section>

			<section className="mt-3 rounded-panel bg-ink-900 p-6">
				<SectionHead title="Ruang" label="( 05 )" />
				<fieldset className="no-scrollbar mb-4 flex min-w-0 gap-1 overflow-x-auto">
					<legend className="sr-only">Pilih ruang</legend>
					{ROOMS.map((r) => (
						<button
							key={r}
							type="button"
							aria-pressed={room === r}
							onClick={() => setRoom(r)}
							className="inline-flex h-9 shrink-0 items-center rounded-control bg-ink-800 px-3.5 font-semibold text-sm aria-pressed:bg-paper aria-pressed:text-ink-950"
						>
							<RollText>{r}</RollText>
						</button>
					))}
				</fieldset>
				<RoomPane room={room} />
			</section>
		</div>
	);
}

function SectionHead({ title, label }: { title: string; label: string }) {
	return (
		<div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
			<h2 className="font-extrabold text-3xl tracking-[-0.045em]">{title}</h2>
			<span className="font-mono text-ink-500 text-xs">{label}</span>
		</div>
	);
}

function NewCard({
	kind,
	title,
	category,
	href,
	fullPage = false,
}: {
	kind: string;
	title: string;
	category: string;
	href: string;
	fullPage?: boolean;
}) {
	const body = (
		<>
			<span className="font-mono text-sun text-xs">{kind}</span>
			<span>
				<span className="block font-semibold tracking-[-0.02em]">{title}</span>
				<span className="text-ink-500 text-sm">{category}</span>
			</span>
		</>
	);
	const cls =
		"flex flex-col justify-between gap-8 rounded-card bg-ink-800 p-3 transition-colors hover:bg-ink-700";
	return href.startsWith("/") && !fullPage ? (
		<Link to={href} className={cls}>
			{body}
		</Link>
	) : (
		<a href={href} className={cls}>
			{body}
		</a>
	);
}

function RoomPane({ room }: { room: Room }) {
	if (room === "Top-up") {
		const featured = CATALOG.flatMap((c) => c.products)
			.filter((p) => p.availability === "available")
			.slice(0, 4);
		return (
			<div>
				<div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-2">
					{featured.map((p) => (
						<ProductCard key={p.id} product={p} />
					))}
				</div>
				<MoreLink to="/topup">Lihat semua top-up</MoreLink>
			</div>
		);
	}
	if (room === "Cerita") {
		return (
			<div>
				<div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-2">
					{STORIES.map((s) => (
						<Link
							key={s.slug}
							to="/cerita/$slug"
							params={{ slug: s.slug }}
							className="flex flex-col justify-between gap-8 rounded-card bg-ink-800 p-4 transition-colors hover:bg-ink-700"
						>
							<span className="h-1 w-8 rounded-full bg-coral" />
							<span>
								<span className="block font-semibold text-lg tracking-[-0.02em]">
									{s.title}
								</span>
								<span className="font-mono text-ink-500 text-xs">{s.meta}</span>
							</span>
						</Link>
					))}
				</div>
				<Link
					to="/cerita"
					className="mt-4 inline-block font-mono text-sun text-xs"
				>
					Semua cerita →
				</Link>
			</div>
		);
	}
	if (room === "Games") {
		return (
			<div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-2">
				<Link
					to="/games"
					hash="balok"
					className="flex flex-col justify-between gap-8 rounded-card bg-ink-800 p-4 transition-colors hover:bg-ink-700"
				>
					<span className="font-mono text-sun text-xs">game baru · bisa offline</span>
					<span className="font-extrabold text-2xl tracking-[-0.04em]">
						Balok Saku
					</span>
				</Link>
				<Link
					to="/games"
					hash="refleks"
					className="flex flex-col justify-between gap-8 rounded-card bg-volt p-4 text-paper"
				>
					<span className="font-mono text-xs">main sekarang</span>
					<span className="font-extrabold text-2xl tracking-[-0.04em]">
						Refleks
					</span>
				</Link>
				<Link
					to="/games"
					hash="barista"
					className="flex flex-col justify-between gap-8 rounded-card bg-sun p-4 text-night"
				>
					<span className="font-mono text-xs">main sekarang</span>
					<span className="font-extrabold text-2xl tracking-[-0.04em]">
						Barista Rush
					</span>
				</Link>
			</div>
		);
	}
	if (room === "Lounge") {
		return (
			<div className="rounded-card bg-ink-800 p-4">
				<p className="font-semibold">Pulaumu, karaktermu</p>
				<p className="mt-1 max-w-prose text-ink-500 text-sm">
					Jalan-jalan di pulau 3D, atur suasana dan karakter sesuai keinginanmu.
					Klik karakter untuk membuka jurnal. Konfigurasi pulau disimpan di browser ini.
				</p>
				<a href="/lounge" className="mt-4 inline-block font-mono text-sun text-xs">
					<RollText>Masuk Lounge</RollText> →
				</a>
			</div>
		);
	}
	return (
		<div className="rounded-card bg-ink-800 p-4">
			<p className="font-semibold">Ulasan tempat</p>
			<p className="mt-1 text-ink-500 text-sm">
				Tulis pengalamanmu di suatu tempat tanpa nama, lalu baca cerita orang
				lain di timeline.
			</p>
			<MoreLink to="/ulasan">Buka timeline</MoreLink>
		</div>
	);
}

function MoreLink({
	to,
	children,
}: {
	to: "/topup" | "/ulasan";
	children: string;
}) {
	return (
		<Link to={to} className="mt-4 inline-block font-mono text-sun text-xs">
			<RollText>{children}</RollText> →
		</Link>
	);
}
