import { useState } from "react";

const ACCENTS = [
	{ id: "sun", name: "Kuning", color: "#ffd60a" },
	{ id: "pink", name: "Pink lembut", color: "#ffb3c8" },
];

export function AccentPicker() {
	const [accent, setAccent] = useState(
		() => document.documentElement.dataset.accent || "sun",
	);
	const [open, setOpen] = useState(false);
	const pick = (id: string) => {
		if (id === "sun") delete document.documentElement.dataset.accent;
		else document.documentElement.dataset.accent = id;
		localStorage.setItem("chill6-accent", id);
		setAccent(id);
		setOpen(false);
	};
	return (
		<div className="relative">
			<button
				type="button"
				onClick={() => setOpen(!open)}
				aria-label="Ganti warna aksen"
				aria-expanded={open}
				title="Warna aksen"
				className="inline-flex h-8 w-8 items-center justify-center rounded-control transition-colors hover:bg-ink-800"
			>
				<span className="h-3.5 w-3.5 rounded-full bg-sun" />
			</button>
			{open && (
				<div className="absolute top-10 left-0 z-30 flex gap-1 rounded-card bg-ink-900 p-1.5 shadow-[0_8px_24px_rgba(0,0,0,0.3)]">
					{ACCENTS.map(a => (
						<button
							key={a.id}
							type="button"
							onClick={() => pick(a.id)}
							aria-pressed={accent === a.id}
							aria-label={a.name}
							title={a.name}
							className="inline-flex h-8 w-8 items-center justify-center rounded-control hover:bg-ink-800 aria-pressed:bg-ink-800"
						>
							<span className="h-4 w-4 rounded-full" style={{ background: a.color }} />
						</button>
					))}
				</div>
			)}
		</div>
	);
}
