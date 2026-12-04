import { useEffect, useRef } from "react";

declare global {
	interface Window {
		turnstile?: {
			render: (el: HTMLElement, options: Record<string, unknown>) => string;
			reset: (id: string) => void;
			remove: (id: string) => void;
		};
	}
}

// Cloudflare's always-pass test key on localhost; the real key only works on chill6.space.
const SITE_KEY =
	location.hostname === "localhost"
		? "1x00000000000000000000AA"
		: "0x4AAAAAAGfYXttrGNnuAA-t";
const SCRIPT =
	"https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

let loading: Promise<void> | null = null;
function loadScript() {
	loading ??= new Promise((resolve, reject) => {
		const s = document.createElement("script");
		s.src = SCRIPT;
		s.async = true;
		s.onload = () => resolve();
		s.onerror = () => {
			loading = null;
			reject(new Error("Turnstile failed to load"));
		};
		document.head.appendChild(s);
	});
	return loading;
}

/**
 * Cloudflare Turnstile check. Calls onToken with a fresh one-time token, or null when it expires.
 * Change resetKey to get a new token after each submit.
 */
export function Turnstile({
	onToken,
	resetKey,
}: {
	onToken: (token: string | null) => void;
	resetKey: number;
}) {
	const box = useRef<HTMLDivElement>(null);
	const widget = useRef<string | null>(null);
	const callback = useRef(onToken);
	callback.current = onToken;

	useEffect(() => {
		let cancelled = false;
		loadScript()
			.then(() => {
				if (cancelled || !box.current || !window.turnstile) return;
				widget.current = window.turnstile.render(box.current, {
					sitekey: SITE_KEY,
					theme: "dark",
					language: "id",
					callback: (t: string) => callback.current(t),
					"expired-callback": () => callback.current(null),
					"error-callback": () => callback.current(null),
				});
			})
			.catch(() => callback.current(null));
		return () => {
			cancelled = true;
			if (widget.current) window.turnstile?.remove(widget.current);
			widget.current = null;
		};
	}, []);

	useEffect(() => {
		if (resetKey > 0 && widget.current) {
			callback.current(null);
			window.turnstile?.reset(widget.current);
		}
	}, [resetKey]);

	return <div ref={box} className="min-h-[65px]" />;
}
