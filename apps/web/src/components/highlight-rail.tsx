import { Link } from "@tanstack/react-router";
import { type ComponentProps, useEffect, useRef } from "react";

export interface Highlight {
	tag: string;
	title: string;
	meta: string;
	href: string;
	bg: string;
	fg: string;
}

/**
 * Horizontal rail of cards: scroll, drag or arrow keys.
 * Cards away from the centre turn away in 3D (skipped with reduced motion).
 */
export function HighlightRail({ items }: { items: Highlight[] }) {
	const rail = useRef<HTMLElement>(null);

	useEffect(() => {
		const el = rail.current;
		if (!el) return;
		const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
		let frame = 0;

		const tilt = () => {
			frame = 0;
			if (still) return;
			const box = el.getBoundingClientRect();
			const mid = box.left + box.width / 2;
			for (const card of Array.from(el.children) as HTMLElement[]) {
				const b = card.getBoundingClientRect();
				const k = Math.max(
					-1,
					Math.min(1, (b.left + b.width / 2 - mid) / (box.width / 2)),
				);
				card.style.transform = `rotateY(${-k * 28}deg) translateZ(${-Math.abs(k) * 60}px)`;
			}
		};
		const queue = () => {
			if (!frame) frame = requestAnimationFrame(tilt);
		};

		// Drag to scroll with a mouse; touch already scrolls natively.
		let down = false;
		let moved = false;
		let startX = 0;
		let startLeft = 0;
		const onDown = (e: PointerEvent) => {
			if (e.pointerType !== "mouse") return;
			down = true;
			moved = false;
			startX = e.clientX;
			startLeft = el.scrollLeft;
		};
		const onMove = (e: PointerEvent) => {
			if (!down) return;
			const dx = e.clientX - startX;
			if (Math.abs(dx) > 4) {
				moved = true;
				el.dataset.dragging = "true";
			}
			el.scrollLeft = startLeft - dx;
		};
		const onUp = () => {
			down = false;
			delete el.dataset.dragging;
		};
		// A drag must not also follow the link under the pointer.
		const onClick = (e: MouseEvent) => {
			if (moved) {
				e.preventDefault();
				moved = false;
			}
		};

		el.addEventListener("scroll", queue, { passive: true });
		el.addEventListener("pointerdown", onDown);
		window.addEventListener("pointermove", onMove);
		window.addEventListener("pointerup", onUp);
		el.addEventListener("click", onClick, true);
		const ro = new ResizeObserver(queue);
		ro.observe(el);
		el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2;
		queue();

		return () => {
			cancelAnimationFrame(frame);
			el.removeEventListener("scroll", queue);
			el.removeEventListener("pointerdown", onDown);
			window.removeEventListener("pointermove", onMove);
			window.removeEventListener("pointerup", onUp);
			el.removeEventListener("click", onClick, true);
			ro.disconnect();
		};
	}, []);

	return (
		<div>
			<section
				ref={rail}
				className="no-scrollbar flex cursor-grab snap-x snap-mandatory gap-3 overflow-x-auto px-[max(12px,calc(50%-100px))] py-8 [perspective:900px] data-[dragging]:cursor-grabbing data-[dragging]:snap-none"
				aria-label="Sorotan"
			>
				{items.map((item) => (
					<CardLink
						key={item.title}
						href={item.href}
						className="flex h-64 w-52 shrink-0 select-none snap-center flex-col justify-between rounded-panel p-4 transition-transform duration-200 ease-out [transform-style:preserve-3d]"
						style={{ background: item.bg, color: item.fg }}
					>
						<span className="w-fit rounded-full bg-black/15 px-2 py-0.5 font-mono text-xs">
							{item.tag}
						</span>
						<span>
							<span className="block font-extrabold text-2xl leading-none tracking-[-0.04em]">
								{item.title}
							</span>
							<span className="mt-1 block font-mono text-xs opacity-75">
								{item.meta}
							</span>
						</span>
					</CardLink>
				))}
			</section>
			<p
				className="text-center font-mono text-ink-500 text-xs"
				aria-hidden="true"
			>
				← geser →
			</p>
		</div>
	);
}

/** Internal paths go through the router; anything else is a plain link. */
function CardLink({ href, ...props }: ComponentProps<"a"> & { href: string }) {
	if (href.startsWith("/")) {
		return <Link to={href} draggable={false} {...props} />;
	}
	return <a href={href} draggable={false} {...props} />;
}
