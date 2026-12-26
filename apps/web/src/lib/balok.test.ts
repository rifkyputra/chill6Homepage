import { expect, test } from "bun:test";
import { fits, hasMove, newGame, pieces, place, restore } from "./balok";

const single = pieces.findIndex((piece) => piece.cells.length === 1);

function play(...args: Parameters<typeof place>) {
	const move = place(...args);
	if (!move) throw new Error("Expected a legal placement");
	return move;
}

test("opening offers a corner, bar and square in different colors", () => {
	const game = newGame(80);
	expect(game.board).toEqual(Array(64).fill(0));
	expect(game.best).toBe(80);
	expect(game.score).toBe(0);
	expect(game.combo).toBe(0);
	const opening = game.tray.filter((id) => id !== null).map((id) => pieces[id]);
	expect(new Set(opening.map((piece) => piece.color)).size).toBe(3);
	expect(opening.map((p) => [p.width, p.height, p.cells.length])).toEqual([
		[2, 2, 3],
		[3, 1, 3],
		[2, 2, 4],
	]);
});

test("every shape fits flush against the bottom right but cannot wrap or overhang", () => {
	const { board } = newGame();
	for (const piece of pieces) {
		const x = 8 - piece.width;
		const y = 8 - piece.height;
		expect(fits(board, piece, x, y)).toBe(true);
		expect(fits(board, piece, x + 1, 0)).toBe(false);
		expect(fits(board, piece, 0, y + 1)).toBe(false);
	}
});

test("placement respects the corner cutout, preserves inputs and consumes only its slot", () => {
	const game = newGame(100);
	game.board[15] = 5;
	const before = structuredClone(game);
	const { game: next, lines } = play(game, 0, 6, 1);
	expect(lines).toBe(0);
	expect(next.board.slice(14, 16)).toEqual([1, 5]);
	expect(next.board.slice(22, 24)).toEqual([1, 1]);
	expect(next.tray).toEqual([null, 1, 2]);
	expect(next.score).toBe(3);
	expect(next.best).toBe(100);
	expect(game).toEqual(before);
	expect(place(next, 0, 0, 0)).toBeNull();
	expect(place(next, 1, 4, 2)).toBeNull();
});

test("bad slots and non-grid positions are rejected without modifying the game", () => {
	const game = newGame();
	for (const slot of [-1, 3, 0.5, Number.NaN])
		expect(place(game, slot, 0, 0)).toBeNull();
	for (const n of [-1, 0.5, 7, Number.POSITIVE_INFINITY, Number.NaN]) {
		expect(place(game, 2, n, 0)).toBeNull();
		expect(place(game, 2, 0, n)).toBeNull();
	}
	expect(game).toEqual(newGame());
});

test("a square completes two rows and two columns at once, counting each line once", () => {
	const game = newGame();
	for (let i = 0; i < 6; i++) {
		game.board[48 + i] = game.board[56 + i] = 1;
		game.board[i * 8 + 6] = game.board[i * 8 + 7] = 2;
	}
	game.board[9] = 5;
	const { game: next, lines, rows, columns } = play(game, 2, 6, 6);
	expect(rows).toBe(0b11000000);
	expect(columns).toBe(0b11000000);
	expect(lines).toBe(4);
	const expected = Array(64).fill(0);
	expected[9] = 5;
	expect(next.board).toEqual(expected);
	expect(next.combo).toBe(1);
	expect(next.score).toBe(164);
	expect(next.best).toBe(164);
});

test("consecutive clears earn a bonus, then a quiet move resets the streak and refills", () => {
	const game = newGame();
	game.tray = [single, single, single];
	game.board.fill(2, 0, 7).fill(3, 8, 15);
	const clear = play(game, 1, 7, 0);
	expect(clear.rows).toBe(1);
	expect(clear.columns).toBe(0);
	const first = clear.game;
	expect(first.score).toBe(11);
	expect(first.tray).toEqual([single, null, single]);
	const second = play(first, 2, 7, 1).game;
	expect(second.score).toBe(27);
	expect(second.combo).toBe(2);
	const last = play(second, 0, 7, 7).game;
	expect(last.combo).toBe(0);
	expect(last.score).toBe(28);
	expect(last.board[63]).toBe(pieces[single].color);
	expect(last.tray).toHaveLength(3);
	for (const id of last.tray) expect(id !== null && !!pieces[id]).toBe(true);
	expect(second.tray).toEqual([single, null, null]);
});

test("loss depends on remaining shapes, not just empty tiles; restore preserves loss", () => {
	const game = newGame();
	for (let i = 0; i < 64; i++) game.board[i] = (i + Math.floor(i / 8)) % 2;
	game.tray = [null, 1, single];
	expect(hasMove(game)).toBe(true);
	const lost = play(game, 2, 7, 7).game;
	expect(hasMove(lost)).toBe(false);
	expect(restore(JSON.stringify(lost))).toEqual(lost);
});

test("hasMove finds the last legal anchor in the last slot, including ID zero", () => {
	const game = newGame();
	game.board.fill(1);
	game.board[54] = game.board[62] = game.board[63] = 0;
	game.tray = [null, 2, 0];
	expect(hasMove(game)).toBe(true);
});

test("restore round-trips an active streak and partially used tray", () => {
	const game = newGame(500);
	game.board.fill(5, 0, 5);
	const saved = play(game, 1, 5, 0).game;
	expect(restore(JSON.stringify(saved))).toEqual(saved);
});

test("missing, malformed or out-of-range saves start fresh", () => {
	for (const raw of [null, "", "{", "null", "[]", "true", "{}"]) {
		expect(restore(raw)).toEqual(newGame());
	}
	const saved = newGame(80);
	for (const change of [
		{ board: null },
		{ board: Array(63).fill(0) },
		{ board: Array(64).fill(6) },
		{ board: Array(64).fill(1.5) },
		{ board: Array(64).fill("0") },
		{ tray: [1, 2] },
		{ tray: [null, null, null] },
		{ tray: [0, 1, pieces.length] },
		{ tray: [0, -1, 2] },
		{ tray: [0, "1", 2] },
		{ tray: [0, 1.5, 2] },
		{ score: -1 },
		{ score: 81 },
		{ best: 1.5 },
		{ best: "80" },
		{ combo: -1 },
		{ combo: 2 },
		{ combo: undefined },
	]) {
		expect(restore(JSON.stringify({ ...saved, ...change }))).toEqual(newGame());
	}
});
