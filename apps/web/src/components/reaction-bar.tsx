import { useState } from "react";
import {
	REACTIONS,
	type ReactionKind,
	type Reactions,
	reactTo,
} from "@/lib/ulasan-api";

/** All reactions in a row; tap toggles yours, shown at once and corrected by the server. */
export function ReactionBar({
	postId,
	initial,
}: {
	postId: number;
	initial: Reactions;
}) {
	const [state, setState] = useState(initial);
	const [busy, setBusy] = useState<ReactionKind | null>(null);

	async function toggle(kind: ReactionKind) {
		if (busy) return;
		const before = state;
		const on = !state.mine.includes(kind);
		const count = (state.counts[kind] ?? 0) + (on ? 1 : -1);
		setState({
			counts: { ...state.counts, [kind]: Math.max(0, count) },
			mine: on ? [...state.mine, kind] : state.mine.filter((k) => k !== kind),
		});
		setBusy(kind);
		try {
			setState((await reactTo(postId, kind)).reactions);
		} catch {
			setState(before);
		} finally {
			setBusy(null);
		}
	}

	return (
		<div className="mt-3 flex flex-wrap gap-1">
			{REACTIONS.map((r) => {
				const n = state.counts[r.kind] ?? 0;
				const mine = state.mine.includes(r.kind);
				return (
					<button
						key={r.kind}
						type="button"
						onClick={() => toggle(r.kind)}
						aria-pressed={mine}
						aria-label={`${r.label}${n ? `, ${n}` : ""}`}
						title={r.label}
						className="inline-flex h-8 min-w-9 items-center justify-center gap-1 rounded-full bg-ink-950/40 px-1.5 text-sm transition-colors hover:bg-ink-700 aria-pressed:bg-sun/20 aria-pressed:outline aria-pressed:outline-1 aria-pressed:outline-sun"
					>
						<span aria-hidden="true">{r.emoji}</span>
						{n > 0 && (
							<span className="font-mono text-xs tabular-nums">{n}</span>
						)}
					</button>
				);
			})}
		</div>
	);
}
