import { Link } from "@tanstack/react-router";
import { RollText } from "./roll-text";
import { AccentPicker } from "./accent-picker";
import { ThemeToggle } from "./theme-toggle";

const pill =
	"inline-flex h-9 items-center rounded-control px-3.5 font-semibold text-sm transition-colors";

export default function Header() {
	return (
		<header className="sticky top-3 z-20 px-3">
			<nav className="mx-auto flex max-w-6xl flex-wrap items-center gap-1 rounded-card bg-ink-900/90 py-2 pr-2 pl-4 backdrop-blur">
				<div className="mr-auto flex items-center gap-1">
					<Link to="/" className="font-black text-xl tracking-[-0.05em]">
						chill6<span className="text-sun">.</span>
					</Link>
					<ThemeToggle />
					<AccentPicker />
				</div>
				<div className="no-scrollbar -ml-3.5 order-last flex w-[calc(100%+14px)] items-center gap-1 overflow-x-auto sm:order-none sm:ml-0 sm:w-auto">
					<Link to="/topup" className={`${pill} [&.active]:bg-ink-800`}>
						<RollText>Top-up</RollText>
					</Link>
					<Link to="/cerita" className={`${pill} [&.active]:bg-ink-800`}>
						<RollText>Cerita</RollText>
					</Link>
					<Link to="/games" className={`${pill} [&.active]:bg-ink-800`}>
						<RollText>Games</RollText>
					</Link>
					<Link to="/ulasan" className={`${pill} [&.active]:bg-ink-800`}>
						<RollText>Ulasan</RollText>
					</Link>
					<Link to="/jurnal" className={`${pill} [&.active]:bg-ink-800`}>
						<RollText>Jurnal</RollText>
					</Link>
				</div>
				<Link to="/topup" className={`${pill} ml-1 bg-sun text-night`}>
					<RollText>Top-up cepat</RollText>
				</Link>
			</nav>
		</header>
	);
}
