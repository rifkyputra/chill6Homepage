import { useEffect, useId, useRef, useState } from "react";
import { normaliseTag, popularTags } from "@/lib/ulasan-api";

/**
 * Tag filter: a "Tag" button opens a picker (bottom sheet on phones, dialog on desktop)
 * to search and tick several tags; chosen tags show as removable chips next to the button.
 */
export function TagPicker({
	value,
	onChange,
}: {
	value: string[];
	onChange: (tags: string[]) => void;
}) {
	const searchId = useId();
	const dialog = useRef<HTMLDialogElement>(null);
	const [draft, setDraft] = useState<string[]>(value);
	const [query, setQuery] = useState("");
	const [list, setList] = useState<{ tag: string; n: number }[] | null>(null);
	const [failed, setFailed] = useState(false);

	// Search tags while the picker is open, 250 ms after typing stops.
	useEffect(() => {
		const t = window.setTimeout(() => {
			popularTags(normaliseTag(query) ?? query.trim().toLowerCase(), 50)
				.then((r) => {
					setList(r.tags);
					setFailed(false);
				})
				.catch(() => setFailed(true));
		}, 250);
		return () => window.clearTimeout(t);
	}, [query]);

	function open() {
		setDraft(value);
		setQuery("");
		dialog.current?.showModal();
	}

	function apply(tags: string[]) {
		onChange(tags);
		dialog.current?.close();
	}

	function toggle(tag: string) {
		setDraft((d) =>
			d.includes(tag) ? d.filter((t) => t !== tag) : [...d, tag],
		);
	}

	// Chosen tags stay listed even when the search would hide them.
	const rows = [
		...draft
			.filter((t) => !list?.some((x) => x.tag === t))
			.map((tag) => ({ tag, n: 0 })),
		...(list ?? []),
	];

	return (
		<div className="flex min-w-0 flex-wrap items-center gap-1">
			<button
				type="button"
				onClick={open}
				aria-haspopup="dialog"
				className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 font-semibold text-xs ${value.length ? "bg-sun text-ink-950" : "bg-ink-800"}`}
			>
				<span aria-hidden="true">#</span>
				{value.length ? `Tag (${value.length})` : "Pilih tag"}
			</button>
			{value.map((t) => (
				<button
					key={t}
					type="button"
					onClick={() => onChange(value.filter((x) => x !== t))}
					aria-label={`Hapus filter tag ${t}`}
					className="inline-flex h-8 items-center gap-1 rounded-full bg-ink-800 px-3 font-mono text-xs hover:bg-ink-700"
				>
					#{t} <span aria-hidden="true">×</span>
				</button>
			))}

			{/* biome-ignore lint/a11y/useKeyWithClickEvents: backdrop tap only; Esc already closes a modal dialog */}
			<dialog
				ref={dialog}
				aria-label="Pilih tag"
				onClick={(e) => {
					if (e.target === e.currentTarget) e.currentTarget.close();
				}}
				className="m-0 mt-auto max-h-[85svh] w-full max-w-none flex-col rounded-t-panel bg-ink-900 p-0 text-paper backdrop:bg-black/60 open:flex lg:m-auto lg:max-h-[70vh] lg:w-[440px] lg:rounded-panel"
			>
				<div className="flex items-center justify-between gap-3 px-4 pt-4">
					<h2 className="font-extrabold text-xl tracking-[-0.04em]">
						Pilih tag
					</h2>
					<button
						type="button"
						onClick={() => dialog.current?.close()}
						className="inline-flex h-9 items-center rounded-control bg-ink-800 px-3 font-semibold text-sm"
					>
						Tutup
					</button>
				</div>
				<p className="px-4 pt-1 text-ink-500 text-xs">
					Tampilkan ulasan yang punya salah satu tag yang dipilih.
				</p>
				<div className="px-4 pt-3">
					<label className="sr-only" htmlFor={searchId}>
						Cari tag
					</label>
					<input
						id={searchId}
						type="search"
						value={query}
						onChange={(e) => setQuery(e.target.value)}
						placeholder="Cari tag…"
						className="h-10 w-full rounded-control bg-ink-800 px-3 text-base placeholder:text-ink-500"
					/>
				</div>
				<div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
					{failed && (
						<p className="px-2 py-3 text-coral text-sm">
							Daftar tag gagal dimuat.
						</p>
					)}
					{!failed && list === null && (
						<p className="px-2 py-3 text-ink-500 text-sm">Memuat…</p>
					)}
					{!failed && list !== null && rows.length === 0 && (
						<p className="px-2 py-3 text-ink-500 text-sm">
							{query ? "Tidak ada tag yang cocok." : "Belum ada tag dipakai."}
						</p>
					)}
					<ul>
						{rows.map(({ tag, n }) => {
							const on = draft.includes(tag);
							return (
								<li key={tag}>
									<label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-control px-2 hover:bg-ink-800">
										<input
											type="checkbox"
											checked={on}
											onChange={() => toggle(tag)}
											className="h-4 w-4 accent-[var(--color-sun)]"
										/>
										<span className="flex-1 font-mono text-sm">#{tag}</span>
										{n > 0 && (
											<span className="font-mono text-ink-500 text-xs tabular-nums">
												{n}
											</span>
										)}
									</label>
								</li>
							);
						})}
					</ul>
				</div>
				<div className="flex items-center justify-between gap-2 border-ink-800 border-t px-4 py-3 pb-[max(12px,env(safe-area-inset-bottom))]">
					<button
						type="button"
						onClick={() => setDraft([])}
						disabled={draft.length === 0}
						className="inline-flex h-10 items-center rounded-control px-3 font-semibold text-sm disabled:opacity-40"
					>
						Kosongkan
					</button>
					<button
						type="button"
						onClick={() => apply(draft)}
						className="inline-flex h-10 items-center rounded-control bg-sun px-4 font-semibold text-ink-950 text-sm"
					>
						{draft.length ? `Terapkan (${draft.length})` : "Tampilkan semua"}
					</button>
				</div>
			</dialog>
		</div>
	);
}
