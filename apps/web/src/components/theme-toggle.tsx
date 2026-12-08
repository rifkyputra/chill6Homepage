import { useState } from "react";

const COLORS = { light: "#f6f4ef", dark: "#141212" };

export function ThemeToggle() {
	const [light, setLight] = useState(() =>
		document.documentElement.classList.contains("light"),
	);
	const toggle = () => {
		const next = !light;
		document.documentElement.classList.toggle("light", next);
		localStorage.setItem("chill6-theme", next ? "light" : "dark");
		document
			.querySelector('meta[name="theme-color"]')
			?.setAttribute("content", next ? COLORS.light : COLORS.dark);
		setLight(next);
	};
	return (
		<button
			type="button"
			onClick={toggle}
			aria-label={light ? "Mode gelap" : "Mode terang"}
			title={light ? "Mode gelap" : "Mode terang"}
			className="inline-flex h-8 w-8 items-center justify-center rounded-control text-ink-500 transition-colors hover:bg-ink-800 hover:text-paper"
		>
			<svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
				{light ? (
					<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
				) : (
					<>
						<circle cx="12" cy="12" r="4" />
						<path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
					</>
				)}
			</svg>
		</button>
	);
}
