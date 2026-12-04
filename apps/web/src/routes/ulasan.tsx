import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/ulasan")({
	component: Ulasan,
	head: () => ({ meta: [{ title: "Ulasan tempat · chill6" }] }),
});

const PLAN = [
	["Tanpa akun", "Kamu dapat nama samaran acak, misalnya kucing-oranye-27."],
	[
		"Seperti timeline",
		"Tulisan pendek soal pengalamanmu di suatu tempat, urut dari yang terbaru.",
	],
	["Tanpa bintang", "Ceritakan apa yang terjadi. Tidak ada skor 1–5."],
	[
		"Ada tombol lapor",
		"Tulisan yang menyerang orang atau berisi data pribadi bisa dilaporkan dan diturunkan.",
	],
];

function Ulasan() {
	return (
		<div className="mx-auto max-w-6xl px-3">
			<section className="px-3 pt-16 pb-8">
				<p className="font-mono text-ink-500 text-xs">( segera dibuka )</p>
				<h1 className="mt-2 font-black text-[clamp(48px,10vw,112px)] leading-[0.85] tracking-[-0.07em]">
					Ulasan tempat
				</h1>
				<p className="mt-4 max-w-[48ch] text-ink-500 text-sm leading-relaxed">
					Timeline pengalaman orang di suatu tempat, ditulis tanpa nama. Fitur
					ini sedang dibangun.
				</p>
			</section>
			<section className="rounded-panel bg-ink-900 p-6">
				<div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-2">
					{PLAN.map(([title, body], i) => (
						<div
							key={title}
							className="flex flex-col justify-between gap-8 rounded-card bg-ink-800 p-4"
						>
							<span className="font-mono text-sun text-xs">0{i + 1}</span>
							<span>
								<span className="block font-semibold tracking-[-0.02em]">
									{title}
								</span>
								<span className="text-ink-500 text-sm">{body}</span>
							</span>
						</div>
					))}
				</div>
			</section>
		</div>
	);
}
