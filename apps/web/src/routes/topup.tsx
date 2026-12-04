import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { ProductCard } from "@/components/product-card";
import { RollText } from "@/components/roll-text";
import { CATALOG } from "@/lib/catalog";

export const Route = createFileRoute("/topup")({
	component: Topup,
	head: () => ({ meta: [{ title: "Top-up · chill6" }] }),
});

function Topup() {
	const [active, setActive] = useState("semua");
	const shown =
		active === "semua" ? CATALOG : CATALOG.filter((c) => c.id === active);

	return (
		<div className="mx-auto max-w-6xl px-3">
			<section className="px-3 pt-16 pb-8">
				<p className="font-mono text-ink-500 text-xs">( app prem & top-up )</p>
				<h1 className="mt-2 font-black text-[clamp(48px,10vw,112px)] leading-[0.85] tracking-[-0.07em]">
					Top-up
				</h1>
				<p className="mt-4 max-w-[48ch] text-ink-500 text-sm leading-relaxed">
					Pilih produk, tekan pesan, lalu lanjutkan di WhatsApp. Pembayaran dan
					pengiriman diurus di chat.
				</p>
			</section>

			<fieldset className="no-scrollbar sticky top-20 z-10 mb-3 flex min-w-0 gap-1 overflow-x-auto rounded-card bg-ink-950/90 py-2 backdrop-blur">
				<legend className="sr-only">Kategori</legend>
				{[{ id: "semua", label: "Semua" }, ...CATALOG].map((c) => (
					<button
						key={c.id}
						type="button"
						aria-pressed={active === c.id}
						onClick={() => setActive(c.id)}
						className="inline-flex h-9 shrink-0 items-center rounded-control bg-ink-800 px-3.5 font-semibold text-sm aria-pressed:bg-paper aria-pressed:text-ink-950"
					>
						<RollText>{c.label}</RollText>
					</button>
				))}
			</fieldset>

			<div className="flex flex-col gap-3">
				{shown.map((c) => (
					<section key={c.id} className="rounded-panel bg-ink-900 p-6">
						<div className="mb-4 flex items-baseline justify-between gap-3">
							<h2 className="font-extrabold text-2xl tracking-[-0.045em]">
								{c.label}
							</h2>
							<span className="font-mono text-ink-500 text-xs">
								( {String(c.products.length).padStart(2, "0")} )
							</span>
						</div>
						<div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-2">
							{c.products.map((p) => (
								<ProductCard key={p.id} product={p} />
							))}
						</div>
					</section>
				))}
			</div>
		</div>
	);
}
