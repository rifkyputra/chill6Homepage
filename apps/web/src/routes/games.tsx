import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { BalokSaku } from "@/components/balok-saku";
import { BaristaRush } from "@/components/barista-rush";
import { RollText } from "@/components/roll-text";

export const Route = createFileRoute("/games")({
	component: Games,
	head: () => ({ meta: [{ title: "Games · chill6" }] }),
});

const BEST_KEY = "chill6.refleks.best";

type Phase =
	| { kind: "idle" }
	| { kind: "wait" }
	| { kind: "go"; at: number }
	| { kind: "result"; ms: number }
	| { kind: "early" };

function readBest() {
	const n = Number(localStorage.getItem(BEST_KEY));
	return Number.isFinite(n) && n > 0 ? n : null;
}

function Games() {
	const [phase, setPhase] = useState<Phase>({ kind: "idle" });
	const [best, setBest] = useState<number | null>(null);
	const timer = useRef<number>(0);

	useEffect(() => {
		setBest(readBest());
		return () => window.clearTimeout(timer.current);
	}, []);

	function press() {
		if (phase.kind === "wait") {
			window.clearTimeout(timer.current);
			setPhase({ kind: "early" });
			return;
		}
		if (phase.kind === "go") {
			const ms = Math.round(performance.now() - phase.at);
			setPhase({ kind: "result", ms });
			if (best === null || ms < best) {
				setBest(ms);
				localStorage.setItem(BEST_KEY, String(ms));
			}
			return;
		}
		setPhase({ kind: "wait" });
		timer.current = window.setTimeout(
			() => setPhase({ kind: "go", at: performance.now() }),
			1500 + Math.random() * 2500,
		);
	}

	const view = {
		idle: {
			bg: "bg-ink-800",
			big: "Mulai",
			small: "Tekan, lalu tunggu layar jadi kuning.",
		},
		wait: { bg: "bg-ink-800", big: "Tunggu…", small: "Jangan tekan dulu." },
		go: {
			bg: "bg-sun text-night",
			big: "Sekarang!",
			small: "Tekan secepatnya.",
		},
		result: {
			bg: "bg-volt",
			big: phase.kind === "result" ? `${phase.ms} ms` : "",
			small: "Tekan untuk main lagi.",
		},
		early: {
			bg: "bg-coral text-night",
			big: "Kecepetan",
			small: "Tekan untuk ulang.",
		},
	}[phase.kind];

	return (
		<div className="mx-auto max-w-6xl px-3">
			<nav
				aria-label="Pilih game"
				className="flex flex-wrap justify-center gap-1 py-4 font-semibold text-sm"
			>
				{[
					["balok", "Balok Saku"],
					["barista", "Barista Rush"],
					["refleks", "Refleks"],
				].map(([id, name]) => (
					<a
						key={id}
						href={`#${id}`}
						className="inline-flex rounded-control bg-ink-900 px-3 py-2.5 hover:bg-ink-800"
					>
						<RollText>{name}</RollText>
					</a>
				))}
			</nav>
			<BalokSaku />
			{/* biome-ignore lint/correctness/useUniqueElementIds: game deep link, rendered once */}
			<section id="barista" className="mt-16 scroll-mt-28 px-3 pb-8">
				<h2 className="font-black text-[clamp(40px,8vw,88px)] leading-[0.85] tracking-[-0.07em]">
					Barista Rush
				</h2>
				<p className="mt-4 max-w-[48ch] text-ink-500 text-sm leading-relaxed">
					Racik pesanan sebelum pelanggan kabur. Satu ronde 75 detik; skor
					terbaik disimpan di perangkat ini saja.
				</p>
			</section>
			<section className="rounded-panel bg-ink-900 p-3">
				<BaristaRush />
			</section>
			{/* biome-ignore lint/correctness/useUniqueElementIds: game deep link, rendered once */}
			<section id="refleks" className="mt-16 scroll-mt-28 px-3 pb-8">
				<h2 className="font-black text-[clamp(40px,8vw,88px)] leading-[0.85] tracking-[-0.07em]">
					Refleks
				</h2>
				<p className="mt-4 max-w-[48ch] text-ink-500 text-sm leading-relaxed">
					Seberapa cepat tanganmu? Skor terbaik disimpan di perangkat ini saja.
				</p>
			</section>
			<section className="rounded-panel bg-ink-900 p-3">
				<button
					type="button"
					// Pointer-down, not click: a click lands ~100 ms late on touch and skews the time.
					onPointerDown={press}
					onKeyDown={(e) => {
						if ((e.key === "Enter" || e.key === " ") && !e.repeat) {
							e.preventDefault();
							press();
						}
					}}
					className={`flex h-[clamp(280px,50svh,480px)] w-full touch-manipulation select-none flex-col items-center justify-center gap-2 rounded-card ${view.bg}`}
				>
					<span
						className="font-black text-[clamp(48px,10vw,96px)] leading-none tracking-[-0.06em]"
						aria-live="polite"
					>
						{view.big}
					</span>
					<span className="text-sm opacity-80">{view.small}</span>
				</button>
				<p className="px-3 pt-3 pb-1 font-mono text-ink-500 text-xs">
					( terbaik: {best === null ? "belum ada" : `${best} ms`} )
				</p>
			</section>
		</div>
	);
}
