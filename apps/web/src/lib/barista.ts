// Barista Rush: game rules, kept free of React so they can be tested.
// One mutable Game object; the component calls these functions and re-renders.

export type Ing =
	| "espresso"
	| "es"
	| "teh"
	| "matcha"
	| "aren"
	| "air"
	| "susu";
export type Quality = "perfect" | "ok" | "off";
export type Tone = "good" | "warn" | "bad" | "info";

export const ING: Record<
	Ing,
	{ label: string; tint: string; color: string; h: number; pour?: number }
> = {
	espresso: { label: "Espresso", tint: "#d79a6a", color: "#5a3420", h: 18 },
	es: { label: "Es", tint: "#9fd8ff", color: "#dff1ff", h: 20 },
	teh: { label: "Teh", tint: "#e8a05a", color: "#b5651d", h: 34 },
	matcha: { label: "Matcha", tint: "#9bd16a", color: "#7fae4e", h: 18 },
	aren: { label: "Gula Aren", tint: "#e0a95f", color: "#9a6332", h: 10 },
	// Poured while held: h grows, `pour` is the target height above what's already in the cup.
	air: { label: "Air", tint: "#6fb6ff", color: "#8fbfe3", h: 0, pour: 40 },
	susu: { label: "Susu", tint: "#f1e6d4", color: "#efe3d0", h: 0, pour: 30 },
};

export const TAP: Ing[] = ["espresso", "es", "teh", "matcha", "aren"];
export const HOLD: Ing[] = ["air", "susu"];

export type Drink = { name: string; steps: Ing[]; at: number };

// `at` = second of the round from which the drink can be ordered.
export const MENU: Drink[] = [
	{ name: "Americano", steps: ["espresso", "air"], at: 0 },
	{ name: "Double Espresso", steps: ["espresso", "espresso"], at: 0 },
	{ name: "Es Teh Manis", steps: ["es", "teh", "aren"], at: 0 },
	{ name: "Matcha Latte", steps: ["matcha", "susu"], at: 20 },
	{ name: "Es Kopi Susu", steps: ["es", "espresso", "susu"], at: 20 },
	{
		name: "Es Kopi Susu Gula Aren",
		steps: ["es", "aren", "espresso", "susu"],
		at: 40,
	},
];

export const ROUND = 75; // seconds
export const CUP = 114; // cup height in px
const POUR_SPEED = 55; // px per second
const MAX_QUEUE = 3;

export type Ticket = { id: number; drink: Drink; left: number; max: number };
export type Layer = { k: Ing; h: number };

export type Game = {
	t: number;
	score: number;
	combo: number;
	served: number;
	lost: number;
	spawnIn: number;
	nextId: number;
	tickets: Ticket[];
	layers: Layer[];
	pours: Quality[];
	pouring: Ing | null;
	msg: { text: string; tone: Tone } | null;
	over: boolean;
};

export function newGame(): Game {
	return {
		t: 0,
		score: 0,
		combo: 0,
		served: 0,
		lost: 0,
		spawnIn: 0,
		nextId: 1,
		tickets: [],
		layers: [],
		pours: [],
		pouring: null,
		msg: null,
		over: false,
	};
}

export const stack = (g: Game) => g.layers.reduce((s, l) => s + l.h, 0);
export const multiplier = (g: Game) =>
	1 + Math.min(Math.max(g.combo - 1, 0), 4) * 0.25;

function say(g: Game, text: string, tone: Tone) {
	g.msg = { text, tone };
}

function clearCup(g: Game) {
	g.layers = [];
	g.pours = [];
	g.pouring = null;
}

function spill(g: Game) {
	clearCup(g);
	g.combo = 0;
	say(g, "Tumpah! Gelas dibuang.", "bad");
}

function spawn(g: Game, rand: () => number) {
	const pool = MENU.filter((m) => m.at <= g.t);
	const drink = pool[Math.floor(rand() * pool.length)];
	const patience = Math.max(14, 24 - g.t * 0.13);
	g.tickets.push({ id: g.nextId++, drink, left: patience, max: patience });
}

export function add(g: Game, k: Ing) {
	if (g.over || g.pouring || ING[k].pour) return;
	if (stack(g) + ING[k].h > CUP) return spill(g);
	g.layers.push({ k, h: ING[k].h });
}

export function startPour(g: Game, k: Ing) {
	if (g.over || g.pouring || !ING[k].pour) return;
	if (g.layers.some((l) => l.k === k)) {
		say(g, `${ING[k].label} sudah dituang.`, "warn");
		return;
	}
	g.layers.push({ k, h: 0 });
	g.pouring = k;
}

export function endPour(g: Game) {
	const k = g.pouring;
	if (!k) return;
	g.pouring = null;
	const target = ING[k].pour ?? 0;
	const h = g.layers[g.layers.length - 1].h;
	const d = Math.abs(h - target);
	const q: Quality = d <= 3 ? "perfect" : d <= 8 ? "ok" : "off";
	g.pours.push(q);
	const label = ING[k].label;
	if (q === "perfect") say(g, `${label} pas!`, "good");
	else if (q === "ok") say(g, `${label} oke`, "good");
	else
		say(
			g,
			`${label} ${h > target ? "kebanyakan" : "kurang"}, tanpa tip`,
			"warn",
		);
}

export function trash(g: Game) {
	if (g.over || g.pouring) return;
	clearCup(g);
	say(g, "Gelas dibuang.", "info");
}

export function serve(g: Game) {
	if (g.over || g.pouring) return;
	if (!g.layers.length) {
		say(g, "Gelas masih kosong.", "warn");
		return;
	}
	const seq = g.layers.map((l) => l.k).join();
	const idx = g.tickets.findIndex((tk) => tk.drink.steps.join() === seq);
	if (idx < 0) {
		g.combo = 0;
		clearCup(g);
		say(g, "Tidak ada yang pesan itu. Gelas dibuang.", "bad");
		return;
	}
	const [tk] = g.tickets.splice(idx, 1);
	const tip = g.pours.includes("off")
		? 0
		: Math.round((10 * tk.left) / tk.max) +
			5 * g.pours.filter((p) => p === "perfect").length;
	g.combo++;
	const gain = Math.round((10 * tk.drink.steps.length + tip) * multiplier(g));
	g.score += gain;
	g.served++;
	say(
		g,
		`+${gain} · ${tk.drink.name}${g.combo > 1 ? ` · combo x${multiplier(g)}` : ""}`,
		"good",
	);
	clearCup(g);
}

/** Advance the round by dt seconds. */
export function step(g: Game, dt: number, rand: () => number = Math.random) {
	if (g.over) return;
	g.t += dt;
	if (g.tickets.length === 0) g.spawnIn = Math.min(g.spawnIn, 0.6);
	g.spawnIn -= dt;
	if (g.spawnIn <= 0 && g.tickets.length < MAX_QUEUE) {
		spawn(g, rand);
		g.spawnIn = Math.max(3, 7 - g.t * 0.06);
	}
	for (const tk of g.tickets) tk.left -= dt;
	const gone = g.tickets.filter((tk) => tk.left <= 0);
	if (gone.length) {
		g.tickets = g.tickets.filter((tk) => tk.left > 0);
		g.lost += gone.length;
		g.combo = 0;
		say(g, `Pelanggan kabur: ${gone[0].drink.name}`, "bad");
	}
	if (g.pouring) {
		g.layers[g.layers.length - 1].h += POUR_SPEED * dt;
		if (stack(g) > CUP) spill(g);
	}
	if (g.t >= ROUND) {
		endPour(g);
		g.over = true;
	}
}
