import { Link } from "@tanstack/react-router";
import { STORIES_URL } from "@/lib/catalog";
import { whatsappLink } from "@/lib/whatsapp-config";

const link = "text-ink-500 transition-colors hover:text-paper";

export default function Footer() {
	return (
		<footer className="mx-auto mt-24 w-full max-w-6xl px-6 pb-10">
			<p className="font-black text-[clamp(56px,14vw,160px)] leading-[0.8] tracking-[-0.075em]">
				chill6<span className="text-sun">.</span>
			</p>
			<div className="mt-8 flex flex-wrap items-end justify-between gap-6 border-ink-800 border-t pt-6 text-sm">
				<nav className="flex flex-wrap gap-x-6 gap-y-2" aria-label="Footer">
					<Link to="/topup" className={link}>
						Top-up
					</Link>
					<a href={STORIES_URL} className={link}>
						Cerita
					</a>
					<Link to="/games" className={link}>
						Games
					</Link>
					<Link to="/ulasan" className={link}>
						Ulasan
					</Link>
					<a href={whatsappLink("Halo chill6")} className={link}>
						WhatsApp
					</a>
				</nav>
				<p className="font-mono text-ink-500 text-xs">
					( © {new Date().getFullYear()} chill6.space )
				</p>
			</div>
		</footer>
	);
}
