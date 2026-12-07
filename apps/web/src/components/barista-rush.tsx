import { useEffect, useReducer, useRef, useState } from "react";
import {
	add,
	endPour,
	type Game,
	HOLD,
	ING,
	type Ing,
	multiplier,
	newGame,
	ROUND,
	serve,
	stack,
	startPour,
	step,
	TAP,
	trash,
} from "@/lib/barista";

const BEST_KEY = "chill6.barista.best";

// Line icons, 24px grid, drawn with currentColor.
const PATHS: Record<Ing, string[]> = {
	espresso: [
		"M5 10h11v4a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5z",
		"M16 11h1.5a2.5 2.5 0 0 1 0 5H16",
		"M8.5 3.5c0 1 1 1.5 1 2.5M12.5 3.5c0 1 1 1.5 1 2.5",
	],
	es: ["M12 3l8 4.5v9L12 21l-8-4.5v-9z", "M4 7.5L12 12l8-4.5M12 12v9"],
	teh: ["M12 3v6", "M8 9h8l1 9a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2z", "M10 13.5h4"],
	matcha: ["M5 19c0-8 5-14 14-14 0 9-6 14-14 14z", "M5 19l8-8"],
	aren: [
		"M10.5 3h3v3h-3z",
		"M9 6h6l1 3v10a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2V9z",
		"M8 13h8",
	],
	air: [
		"M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z",
		"M9.5 14.5a2.5 2.5 0 0 0 2.5 2.5",
	],
	susu: [
		"M8 3h8v3l2 3v11a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V9l2-3z",
		"M6 9h12M8 6h8",
	],
};

function IngIcon({ k, small }: { k: Ing; small?: boolean }) {
	const tint = ING[k].tint;
	return (
		<span
			aria-hidden="true"
			className={`inline-flex flex-none items-center justify-center ${small ? "size-4 rounded-[5px]" : "size-[30px] rounded-[9px]"}`}
			style={{
				color: tint,
				background: `color-mix(in srgb, ${tint} 16%, transparent)`,
			}}
		>
			<svg
				aria-hidden="true"
				viewBox="0 0 24 24"
				className={small ? "size-[11px]" : "size-[18px]"}
				fill="none"
				stroke="currentColor"
				strokeWidth={small ? 2.2 : 1.8}
				strokeLinecap="round"
				strokeLinejoin="round"
			>
				{PATHS[k].map((d) => (
					<path key={d} d={d} />
				))}
			</svg>
		</span>
	);
}

function Item({ k }: { k: Ing }) {
	return (
		<span className="flex items-center gap-1">
			<IngIcon k={k} small />
			{ING[k].label}
		</span>
	);
}

const TONE = {
	good: "text-[#8fd18f]",
	warn: "text-sun",
	bad: "text-coral",
	info: "text-ink-500",
};

type Status = "idle" | "playing" | "paused" | "over";

function readBest() {
	const n = Number(localStorage.getItem(BEST_KEY));
	return Number.isFinite(n) && n > 0 ? n : 0;
}

export function BaristaRush() {
	const game = useRef<Game>(newGame());
	const root = useRef<HTMLDivElement>(null);
	const [status, setStatus] = useState<Status>("idle");
	const [best, setBest] = useState(0);
	const [newBest, setNewBest] = useState(false);
	const [, render] = useReducer((n: number) => n + 1, 0);
	const g = game.current;

	useEffect(() => setBest(readBest()), []);

	// One animation loop, only while playing.
	useEffect(() => {
		if (status !== "playing") return;
		let frame = 0;
		let last = performance.now();
		const tick = (now: number) => {
			step(game.current, Math.min((now - last) / 1000, 0.05));
			last = now;
			if (game.current.over) {
				const score = game.current.score;
				const prev = readBest();
				setNewBest(score > prev);
				if (score > prev) {
					localStorage.setItem(BEST_KEY, String(score));
					setBest(score);
				}
				setStatus("over");
			} else frame = requestAnimationFrame(tick);
			render();
		};
		frame = requestAnimationFrame(tick);
		const hide = () => {
			if (!document.hidden) return;
			endPour(game.current);
			setStatus("paused");
		};
		document.addEventListener("visibilitychange", hide);
		return () => {
			cancelAnimationFrame(frame);
			document.removeEventListener("visibilitychange", hide);
		};
	}, [status]);

	function act(fn: (g: Game) => void) {
		if (status !== "playing") return;
		fn(game.current);
		render();
	}
	function start() {
		game.current = newGame();
		setNewBest(false);
		// The whole counter has to be on screen while playing.
		root.current?.scrollIntoView({
			block: "start",
			behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
				? "auto"
				: "smooth",
		});
		setStatus("playing");
	}
	function pause() {
		endPour(game.current);
		setStatus((s) => (s === "playing" ? "paused" : s));
	}

	const lastLayer = g.layers[g.layers.length - 1];
	const target =
		g.pouring && lastLayer
			? stack(g) - lastLayer.h + (ING[g.pouring].pour ?? 0)
			: null;

	return (
		<div
			ref={root}
			className="relative mx-auto max-w-[400px] select-none scroll-mt-28 rounded-[28px] border border-ink-700 bg-ink-950 p-3.5"
		>
			<div className="flex items-center gap-2.5 font-mono text-ink-500 text-xs">
				<span>
					( waktu ){" "}
					<b className="text-paper tabular-nums">
						{Math.max(0, Math.ceil(ROUND - g.t))}s
					</b>
				</span>
				<span>
					( skor ) <b className="text-paper tabular-nums">{g.score}</b>
				</span>
				<span>
					( combo ){" "}
					<b className="text-paper tabular-nums">
						{g.combo > 1 ? `x${multiplier(g)}` : "–"}
					</b>
				</span>
				<span className="flex-1" />
				<button
					type="button"
					onClick={pause}
					disabled={status !== "playing"}
					className="rounded-control border border-ink-700 bg-ink-800 px-2.5 py-1 text-paper disabled:opacity-40"
				>
					Jeda
				</button>
			</div>

			<output
				className={`mt-2 block min-h-[18px] font-mono text-xs ${g.msg ? TONE[g.msg.tone] : ""}`}
			>
				{g.msg?.text}
			</output>

			<div className="mt-1.5 mb-2.5 grid min-h-[112px] grid-cols-3 gap-1.5">
				{[0, 1, 2].map((i) => {
					const tk = g.tickets[i];
					if (!tk)
						return (
							<div
								key={`empty-${i}`}
								className="flex items-center justify-center rounded-[10px] border border-ink-700 border-dashed text-ink-700"
							>
								—
							</div>
						);
					const f = Math.max(0, tk.left / tk.max);
					return (
						<div
							key={tk.id}
							className="flex flex-col rounded-[10px] bg-ink-800 p-[7px]"
						>
							<div className="font-extrabold text-xs leading-tight">
								{tk.drink.name}
							</div>
							<ol className="mt-0.5 mb-auto space-y-[3px] pt-0.5 font-mono text-[10px] text-ink-500">
								{tk.drink.steps.map((s, j) => (
									// biome-ignore lint/suspicious/noArrayIndexKey: a recipe can repeat an ingredient
									<li key={j}>
										<Item k={s} />
									</li>
								))}
							</ol>
							<div className="mt-1.5 h-[5px] overflow-hidden rounded-[3px] bg-ink-700">
								<i
									className="block h-full"
									style={{
										width: `${f * 100}%`,
										background:
											f < 0.3
												? "var(--color-coral)"
												: f < 0.6
													? "var(--color-sun)"
													: "var(--color-volt)",
									}}
								/>
							</div>
						</div>
					);
				})}
			</div>

			<div className="flex items-end gap-3.5 rounded-panel bg-ink-900 p-3">
				<div
					aria-hidden="true"
					className="relative h-[114px] w-[86px] flex-none overflow-hidden rounded-b-[18px] border-[3px] border-paper border-t-0"
				>
					<div className="absolute inset-0 flex flex-col-reverse">
						{g.layers.map((l, j) => (
							<div
								// biome-ignore lint/suspicious/noArrayIndexKey: layers only grow or reset
								key={j}
								className="flex-none"
								style={{ height: l.h, background: ING[l.k].color }}
							/>
						))}
					</div>
					{target !== null && (
						<div
							className="absolute inset-x-0 border-sun border-t-2 border-dashed"
							style={{ bottom: target }}
						/>
					)}
				</div>
				<div className="font-mono text-[11px] text-ink-500">
					( racikan )
					<div className="mt-1 flex flex-wrap gap-x-1.5 gap-y-1 text-paper text-xs">
						{g.layers.length
							? g.layers.map((l, j) => (
									// biome-ignore lint/suspicious/noArrayIndexKey: layers only grow or reset
									<Item key={j} k={l.k} />
								))
							: "Gelas kosong"}
					</div>
				</div>
			</div>

			<div className="mt-2.5 grid grid-cols-5 gap-1.5">
				{TAP.map((k) => (
					<button
						key={k}
						type="button"
						onClick={() => act((g) => add(g, k))}
						className="flex h-[62px] touch-manipulation flex-col items-center justify-center gap-[3px] rounded-card border border-ink-700 bg-ink-800 px-0.5 font-bold text-[11px] leading-tight"
					>
						<IngIcon k={k} />
						{ING[k].label}
					</button>
				))}
			</div>
			<div className="mt-2 grid grid-cols-2 gap-2">
				{HOLD.map((k) => (
					<button
						key={k}
						type="button"
						onPointerDown={(e) => {
							e.preventDefault();
							act((g) => startPour(g, k));
						}}
						onPointerUp={() => act(endPour)}
						onPointerLeave={() => act(endPour)}
						onPointerCancel={() => act(endPour)}
						onContextMenu={(e) => e.preventDefault()}
						onKeyDown={(e) => {
							if ((e.key === " " || e.key === "Enter") && !e.repeat) {
								e.preventDefault();
								act((g) => startPour(g, k));
							}
						}}
						onKeyUp={(e) => {
							if (e.key === " " || e.key === "Enter") act(endPour);
						}}
						className={`flex h-[58px] touch-none items-center justify-center gap-2 rounded-card border bg-ink-800 text-left font-bold text-[13px] ${g.pouring === k ? "border-sun bg-ink-700" : "border-ink-700"}`}
					>
						<IngIcon k={k} />
						<span>
							{ING[k].label}
							<small className="block font-normal text-[10px] text-ink-500">
								tahan untuk tuang
							</small>
						</span>
					</button>
				))}
			</div>
			<div className="mt-2 grid grid-cols-[1fr_2fr] gap-2">
				<button
					type="button"
					onClick={() => act(trash)}
					className="h-[54px] rounded-card bg-ink-800 font-extrabold text-[15px]"
				>
					Buang
				</button>
				<button
					type="button"
					onClick={() => act(serve)}
					className="h-[54px] rounded-card bg-sun font-extrabold text-[15px] text-ink-950"
				>
					Sajikan
				</button>
			</div>

			{status !== "playing" && (
				<div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 rounded-[28px] bg-ink-950/95 p-6 text-center">
					<h2 className="font-black text-3xl tracking-[-0.05em]">
						{status === "idle"
							? "Barista Rush"
							: status === "paused"
								? "Jeda"
								: newBest
									? "Rekor baru!"
									: "Tutup kedai"}
					</h2>
					<p className="whitespace-pre-line text-ink-500 text-sm leading-relaxed">
						{status === "idle"
							? "Racik pesanan sesuai urutan di tiket, lalu Sajikan.\nAir dan Susu: tahan tombolnya, lepas pas di garis kuning.\nRonde 75 detik."
							: status === "paused"
								? `Skor ${g.score} · sisa ${Math.ceil(ROUND - g.t)} detik`
								: `Skor ${g.score} · terbaik ${best}\n${g.served} pesanan tersaji · ${g.lost} pelanggan kabur`}
					</p>
					<button
						type="button"
						onClick={() =>
							status === "paused" ? setStatus("playing") : start()
						}
						className="rounded-control bg-sun px-7 py-3 font-extrabold text-ink-950"
					>
						{status === "idle"
							? "Mulai"
							: status === "paused"
								? "Lanjut"
								: "Main lagi"}
					</button>
					{status === "idle" && best > 0 && (
						<p className="font-mono text-ink-500 text-xs">
							( terbaik: {best} )
						</p>
					)}
				</div>
			)}
		</div>
	);
}
