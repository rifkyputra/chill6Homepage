import { describe, expect, test } from "bun:test";
import {
	add,
	CUP,
	endPour,
	type Game,
	MENU,
	newGame,
	ROUND,
	serve,
	startPour,
	step,
} from "./barista";

const first = () => 0; // rand that always picks the first menu item (Americano)

function pour(g: Game, k: "air" | "susu", seconds: number) {
	startPour(g, k);
	g.layers[g.layers.length - 1].h = 0;
	g.layers[g.layers.length - 1].h += 55 * seconds;
	endPour(g);
}

describe("barista", () => {
	test("the first customer arrives at once and orders from the opening menu", () => {
		const g = newGame();
		step(g, 0.016, first);
		expect(g.tickets).toHaveLength(1);
		expect(g.tickets[0].drink.name).toBe("Americano");
	});

	test("a correct Americano with a perfect pour scores base, tip and bonus", () => {
		const g = newGame();
		step(g, 0.016, first);
		add(g, "espresso");
		pour(g, "air", 40 / 55);
		expect(g.pours).toEqual(["perfect"]);
		serve(g);
		expect(g.served).toBe(1);
		expect(g.tickets).toHaveLength(0);
		expect(g.score).toBe(20 + 10 + 5);
	});

	test("a sloppy pour still serves but earns no tip", () => {
		const g = newGame();
		step(g, 0.016, first);
		add(g, "espresso");
		pour(g, "air", 0.2);
		serve(g);
		expect(g.score).toBe(20);
	});

	test("a drink nobody ordered is thrown away and breaks the combo", () => {
		const g = newGame();
		step(g, 0.016, first);
		g.combo = 3;
		add(g, "matcha");
		serve(g);
		expect(g.served).toBe(0);
		expect(g.combo).toBe(0);
		expect(g.layers).toHaveLength(0);
	});

	test("holding a pour too long overflows the cup", () => {
		const g = newGame();
		step(g, 0.016, first);
		startPour(g, "susu");
		for (let i = 0; i < 200 && g.layers.length; i++) step(g, 0.05, first);
		expect(g.layers).toHaveLength(0);
		expect(g.msg?.text).toContain("Tumpah");
		expect(CUP).toBeGreaterThan(0);
	});

	test("customers leave when patience runs out", () => {
		const g = newGame();
		step(g, 0.016, first);
		for (let i = 0; i < 30 * 20; i++) step(g, 0.05, first);
		expect(g.lost).toBeGreaterThan(0);
	});

	test("the round ends at the time limit", () => {
		const g = newGame();
		for (let t = 0; t < ROUND + 1; t += 0.05) step(g, 0.05, first);
		expect(g.over).toBe(true);
	});

	test("every recipe fits in the cup", () => {
		for (const m of MENU) {
			const g = newGame();
			for (const k of m.steps) {
				if (k === "air" || k === "susu") pour(g, k, 40 / 55);
				else add(g, k);
			}
			expect(g.layers.map((l) => l.k)).toEqual(m.steps);
		}
	});
});
