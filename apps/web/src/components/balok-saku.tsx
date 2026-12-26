import { RotateCcw, Trophy, WifiOff } from "lucide-react";
import { type PointerEvent, useEffect, useMemo, useRef, useState } from "react";
import {
	fits,
	type Game,
	hasMove,
	newGame,
	type Piece,
	pieces,
	place,
	restore,
} from "@/lib/balok";
import { RollText } from "./roll-text";
import "./balok-saku.css";

const SAVE = "chill6.balok.v1";
const slots = [0, 1, 2];
const cells = Array.from({ length: 64 }, (_, i) => i);

function loadGame() {
	try {
		return restore(localStorage.getItem(SAVE));
	} catch {
		return newGame();
	}
}

function Shape({ piece }: { piece: Piece }) {
	return (
		<span
			aria-hidden="true"
			className="bs-shape"
			data-size={Math.max(piece.width, piece.height)}
		>
			{piece.cells.map(([x, y]) => (
				<span
					key={`${x}-${y}`}
					className="bs-tile"
					data-color={piece.color}
					style={{ gridColumn: x + 1, gridRow: y + 1 }}
				/>
			))}
		</span>
	);
}

function Mark() {
	return (
		<span className="bs-mark" aria-hidden="true">
			{[1, 1, 0, 3, 1, 1, 3, 3, 2, 2, 2, 3].map((color, i) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: fixed pixel coordinates
				<span className="bs-tile" data-color={color} key={i} />
			))}
		</span>
	);
}

type Impact = {
	cell: number;
	shape: Piece;
	points: number;
	lines: number;
	rows: number;
	columns: number;
	before: number[];
};

// Replay only the cleared tiles above the live board, never delay the next move.
function MoveEffect({
	hit,
	combo,
	onFinish,
}: {
	hit: Impact;
	combo: number;
	onFinish: () => void;
}) {
	const { cell, shape, lines, rows, columns, before, points } = hit;
	const x = (cell % 8) + shape.width / 2;
	const y = Math.floor(cell / 8) + shape.height / 2;
	return (
		<div className="bs-fx" aria-hidden="true">
			{lines > 0 &&
				cells.map((i) => {
					const row = Math.floor(i / 8);
					const col = i % 8;
					const horizontal = rows & (1 << row);
					if (!horizontal && !(columns & (1 << col))) return null;
					return (
						<span
							key={i}
							className="bs-tile bs-clear"
							data-color={before[i] || shape.color}
							style={{
								gridRow: row + 1,
								gridColumn: col + 1,
								animationDelay: `${(horizontal ? col : row) * 32}ms`,
							}}
						/>
					);
				})}
			<div
				className="bs-burst"
				style={{ left: `${x * 12.5}%`, top: `${y * 12.5}%` }}
			>
				{[0, 60, 120, 180, 240, 300].map((angle) => (
					<span key={angle} style={{ rotate: `${angle}deg` }} />
				))}
			</div>
			<div
				className="bs-points"
				data-clear={lines > 0}
				onAnimationEnd={onFinish}
				style={
					lines
						? undefined
						: { left: `${x * 12.5}%`, top: `${Math.max(1.4, y) * 12.5}%` }
				}
			>
				{lines > 0 && (
					<b>{combo > 1 ? `Kombo ×${combo}!` : `${lines} garis!`}</b>
				)}
				+{points}
			</div>
		</div>
	);
}

export function BalokSaku() {
	const [game, setGame] = useState(loadGame);
	const [impact, setImpact] = useState<Impact | null>(null);
	const [selected, select] = useState<number | null>(null);
	const [target, aim] = useState<number | null>(null);
	const [message, say] = useState("");
	const [saved, setSaved] = useState(true);
	const [offlineReady, setOfflineReady] = useState(false);
	const board = useRef<HTMLFieldSetElement>(null);
	const dialog = useRef<HTMLDialogElement>(null);
	const drag = useRef<number | null>(null);
	const over = useMemo(() => !hasMove(game), [game]);
	const id = selected === null ? null : game.tray[selected];
	const piece = id === null ? null : pieces[id];
	const valid =
		piece &&
		target !== null &&
		fits(game.board, piece, target % 8, Math.floor(target / 8));

	useEffect(() => {
		if (!navigator.serviceWorker) return;
		let active = true;
		navigator.serviceWorker.ready.then(() => {
			if (active) setOfflineReady(true);
		});
		return () => {
			active = false;
		};
	}, []);

	function commit(next: Game) {
		setGame(next);
		select(null);
		aim(null);
		try {
			localStorage.setItem(SAVE, JSON.stringify(next));
			setSaved(true);
		} catch {
			setSaved(false);
		}
	}

	function drop(slot: number, cell: number) {
		const shapeId = game.tray[slot];
		if (shapeId === null) return;
		const reduceMotion = window.matchMedia(
			"(prefers-reduced-motion: reduce)",
		).matches;
		const result = place(game, slot, cell % 8, Math.floor(cell / 8));
		if (!result) {
			say("Tidak muat. Coba tempat lain.");
			if (!reduceMotion) {
				board.current?.animate(
					[0, -4, 4, -2, 2, 0].map((x) => ({
						transform: `translateX(${x}px)`,
					})),
					200,
				);
			}
			return;
		}
		const { lines, rows, columns, game: next } = result;
		const points = next.score - game.score;
		setImpact(
			reduceMotion
				? null
				: {
						cell,
						shape: pieces[shapeId],
						points,
						lines,
						rows,
						columns,
						before: game.board,
					},
		);
		const bonus = next.combo > 1 ? ` · Kombo ×${next.combo}` : "";
		say(`+${points} poin${lines ? ` · ${lines} garis${bonus}` : ""}`);
		commit(next);
	}

	// Capture stays on the tray button. Snap the centre of the shape to the pointer.
	function dragTarget(e: PointerEvent, shape: Piece) {
		const rect = board.current?.getBoundingClientRect();
		if (!rect) return null;
		const x = ((e.clientX - rect.left) * 8) / rect.width;
		const y = ((e.clientY - rect.top) * 8) / rect.height;
		if (x < 0 || x >= 8 || y < 0 || y >= 8) return null;
		const col = Math.max(
			0,
			Math.min(8 - shape.width, Math.round(x - shape.width / 2)),
		);
		const row = Math.max(
			0,
			Math.min(8 - shape.height, Math.round(y - shape.height / 2)),
		);
		return row * 8 + col;
	}

	function restart() {
		dialog.current?.close();
		setImpact(null);
		commit(newGame(game.best));
		say("");
	}

	return (
		// biome-ignore lint/correctness/useUniqueElementIds: game deep link, rendered once
		<section id="balok" className="bs-game scroll-mt-28">
			<div className="bs-intro">
				<Mark />
				<h1>
					Balok <span>Saku</span>
				</h1>
				<p>
					Penuhi baris atau kolom untuk menghapusnya. Hapus beberapa garis
					sekaligus untuk bonus!
				</p>
				{offlineReady && (
					<span className="bs-offline">
						<WifiOff size={14} /> Siap offline
					</span>
				)}
			</div>
			<div className="bs-console">
				<div className="bs-hud">
					<div>
						<span>Skor</span>
						<strong
							key={game.score}
							data-score
							className={impact ? "bs-bump" : undefined}
						>
							{game.score}
						</strong>
					</div>
					<div>
						<span>
							<Trophy size={14} /> Rekor
						</span>
						<strong data-best>{game.best}</strong>
					</div>
					<button
						type="button"
						className="bs-reset"
						aria-label="Ulangi"
						title="Ulangi"
						onClick={() => dialog.current?.showModal()}
					>
						<RotateCcw size={18} />
					</button>
				</div>
				<div className="relative">
					<fieldset
						aria-label="Papan Balok Saku"
						ref={board}
						className="bs-board"
						onPointerLeave={() => aim(null)}
					>
						{cells.map((i) => {
							const col = i % 8;
							const row = Math.floor(i / 8);
							const preview =
								target !== null &&
								piece?.cells.some(
									([x, y]) =>
										col === (target % 8) + x &&
										row === Math.floor(target / 8) + y,
								);
							return (
								<button
									key={i}
									type="button"
									className="bs-cell"
									disabled={over}
									aria-label={`Baris ${row + 1}, kolom ${col + 1}, ${game.board[i] ? "terisi" : "kosong"}`}
									tabIndex={i === 0 ? 0 : -1}
									onPointerEnter={() => aim(i)}
									onFocus={(e) => {
										if (e.currentTarget.matches(":focus-visible")) aim(i);
									}}
									onBlur={() => aim(null)}
									onKeyDown={(e) => {
										const moves: Record<string, number> = {
											ArrowLeft: col ? -1 : 0,
											ArrowRight: col < 7 ? 1 : 0,
											ArrowUp: row ? -8 : 0,
											ArrowDown: row < 7 ? 8 : 0,
										};
										if (e.key in moves) {
											e.preventDefault();
											const cell = board.current?.elements.item(
												i + moves[e.key],
											);
											if (cell instanceof HTMLButtonElement) cell.focus();
										}
									}}
									onClick={() =>
										selected === null
											? say("Pilih balok di bawah dulu.")
											: drop(selected, i)
									}
								>
									<span
										className="bs-tile"
										data-color={preview && valid ? piece.color : game.board[i]}
										data-new={
											impact && game.board[i] !== 0 && !impact.before[i]
										}
										data-preview={preview ? (valid ? "yes" : "no") : undefined}
									/>
								</button>
							);
						})}
					</fieldset>
					{impact && (
						<MoveEffect
							key={game.score}
							hit={impact}
							combo={game.combo}
							onFinish={() => setImpact(null)}
						/>
					)}
					{over && (
						<div className="bs-end">
							<h2>Tidak ada ruang lagi</h2>
							<p>Skor akhir: {game.score}</p>
							<button type="button" onClick={restart}>
								<RollText>Main lagi</RollText>
							</button>
						</div>
					)}
				</div>
				<div className="bs-tray">
					{slots.map((slot) => {
						const index = game.tray[slot];
						if (index === null) return <span key={slot} className="bs-used" />;
						const shape = pieces[index];
						return (
							<button
								key={slot}
								type="button"
								disabled={over}
								aria-pressed={slot === selected}
								aria-label={`Balok ${slot + 1}: ${shape.name}`}
								onPointerDown={(e) => {
									if (!e.isPrimary || e.button !== 0) return;
									e.currentTarget.setPointerCapture(e.pointerId);
									drag.current = e.pointerId;
									select(slot);
									aim(null);
									say("");
								}}
								onPointerMove={(e) => {
									if (drag.current === e.pointerId) aim(dragTarget(e, shape));
								}}
								onPointerUp={(e) => {
									if (drag.current !== e.pointerId) return;
									drag.current = null;
									const cell = dragTarget(e, shape);
									if (cell !== null) drop(slot, cell);
								}}
								onLostPointerCapture={() => {
									drag.current = null;
									aim(null);
								}}
								onClick={(e) => {
									if (e.detail === 0) {
										select(slot);
										say("");
										board.current?.querySelector("button")?.focus();
									}
								}}
							>
								<Shape piece={shape} />
							</button>
						);
					})}
				</div>
				<output className="bs-tip">
					{message ||
						(piece
							? "Ketuk papan untuk menaruh balok."
							: "Seret balok atau ketuk balok lalu papan.")}
				</output>
				{!saved && (
					<p role="alert">
						Penyimpanan tidak tersedia. Progres tidak tersimpan.
					</p>
				)}
			</div>
			<dialog className="bs-dialog" ref={dialog} aria-label="Ulangi permainan?">
				<h2>Ulangi permainan?</h2>
				<p>Papan akan dikosongkan. Rekor tetap tersimpan.</p>
				<div className="flex justify-end gap-2">
					<button type="button" onClick={() => dialog.current?.close()}>
						<RollText>Batal</RollText>
					</button>
					<button type="button" onClick={restart}>
						<RollText>Mulai baru</RollText>
					</button>
				</div>
			</dialog>
		</section>
	);
}
