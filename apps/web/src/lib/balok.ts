export type Piece = {
	cells: [number, number][];
	width: number;
	height: number;
	name: string;
	color: number;
};

export type Game = {
	board: number[];
	tray: (number | null)[];
	score: number;
	best: number;
	combo: number;
};

const size = 8;

function shape(name: string, color: number, ...rows: string[]): Piece {
	const cells: Piece["cells"] = [];
	rows.forEach((row, y) => {
		for (let x = 0; x < row.length; x++) {
			if (row[x] === "#") cells.push([x, y]);
		}
	});
	return { cells, width: rows[0].length, height: rows.length, name, color };
}

// Tray IDs are saved by index. Append new shapes without reordering these.
export const pieces: Piece[] = [
	shape("Siku kecil", 1, "#.", "##"),
	shape("Tiga mendatar", 2, "###"),
	shape("Persegi kecil", 3, "##", "##"),
	shape("Satu petak", 4, "#"),
	shape("Dua mendatar", 5, "##"),
	shape("Dua tegak", 1, "#", "#"),
	shape("Tiga tegak", 2, "#", "#", "#"),
	shape("Empat mendatar", 3, "####"),
	shape("Empat tegak", 4, "#", "#", "#", "#"),
	shape("Lima mendatar", 5, "#####"),
	shape("Lima tegak", 5, "#", "#", "#", "#", "#"),
	shape("Persegi besar", 2, "###", "###", "###"),
	shape("Siku kanan atas", 4, "##", ".#"),
	shape("Siku kiri atas", 3, "##", "#."),
	shape("Siku kanan bawah", 5, ".#", "##"),
	shape("Siku besar", 1, "#..", "#..", "###"),
	shape("Huruf T", 4, "###", ".#."),
	shape("T terbalik", 2, ".#.", "###"),
	shape("Tangga naik", 3, ".##", "##."),
	shape("Tangga turun", 1, "##.", ".##"),
	shape("Tanda tambah", 5, ".#.", "###", ".#."),
];

export function newGame(best = 0): Game {
	return {
		board: Array(size * size).fill(0),
		tray: [0, 1, 2],
		score: 0,
		best,
		combo: 0,
	};
}

export function fits(
	board: number[],
	piece: Piece,
	x: number,
	y: number,
): boolean {
	if (!Number.isInteger(x) || !Number.isInteger(y)) return false;
	if (x < 0 || y < 0 || x + piece.width > size || y + piece.height > size)
		return false;
	return piece.cells.every(([dx, dy]) => board[(y + dy) * size + x + dx] === 0);
}

export function hasMove(game: Game): boolean {
	for (const id of game.tray) {
		if (id === null) continue;
		const piece = pieces[id];
		for (let y = 0; y <= size - piece.height; y++) {
			for (let x = 0; x <= size - piece.width; x++) {
				if (fits(game.board, piece, x, y)) return true;
			}
		}
	}
	return false;
}

export function place(
	game: Game,
	slot: number,
	x: number,
	y: number,
): { game: Game; lines: number; rows: number; columns: number } | null {
	const id = game.tray[slot];
	if (id == null || !fits(game.board, pieces[id], x, y)) return null;

	const piece = pieces[id];
	const board = game.board.slice();
	for (const [dx, dy] of piece.cells)
		board[(y + dy) * size + x + dx] = piece.color;

	// Mark both axes before removing any shared tiles.
	let rows = 0;
	let columns = 0;
	let lines = 0;
	for (let i = 0; i < size; i++) {
		let row = true;
		let column = true;
		for (let j = 0; j < size && (row || column); j++) {
			if (!board[i * size + j]) row = false;
			if (!board[j * size + i]) column = false;
		}
		if (row) {
			rows |= 1 << i;
			lines++;
		}
		if (column) {
			columns |= 1 << i;
			lines++;
		}
	}
	if (lines) {
		for (let i = 0; i < size; i++) {
			if (rows & (1 << i)) board.fill(0, i * size, (i + 1) * size);
			if (columns & (1 << i)) {
				for (let j = i; j < board.length; j += size) board[j] = 0;
			}
		}
	}

	const tray = game.tray.slice();
	tray[slot] = null;
	if (!tray.some((item) => item !== null)) {
		for (let i = 0; i < tray.length; i++)
			tray[i] = Math.floor(Math.random() * pieces.length);
	}
	const combo = lines ? game.combo + 1 : 0;
	const score =
		game.score +
		piece.cells.length +
		10 * lines * lines +
		(lines ? 5 * game.combo : 0);
	return {
		game: { board, tray, score, best: Math.max(game.best, score), combo },
		lines,
		rows,
		columns,
	};
}

function integer(
	value: unknown,
	max = Number.MAX_SAFE_INTEGER,
): value is number {
	return (
		typeof value === "number" &&
		Number.isInteger(value) &&
		value >= 0 &&
		value <= max
	);
}

export function restore(raw: string | null): Game {
	if (!raw) return newGame();
	let saved: Partial<Game> | null;
	try {
		saved = JSON.parse(raw);
	} catch {
		return newGame();
	}
	if (!saved) return newGame();
	const { board, tray, score, best, combo } = saved;
	if (
		!Array.isArray(board) ||
		board.length !== size * size ||
		!board.every((tile) => integer(tile, 5))
	)
		return newGame();
	if (
		!Array.isArray(tray) ||
		tray.length !== 3 ||
		!tray.some((id) => id !== null)
	)
		return newGame();
	if (!tray.every((id) => id === null || integer(id, pieces.length - 1)))
		return newGame();
	if (!integer(best) || !integer(score, best) || !integer(combo, score))
		return newGame();
	return { board, tray, score, best, combo };
}
