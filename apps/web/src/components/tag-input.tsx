import { Hash } from "lucide-react";
import { type KeyboardEvent, useEffect, useId, useState } from "react";
import {
	MAX_TAGS,
	normaliseTag,
	popularTags,
	SUGGESTED_TAGS,
} from "@/lib/ulasan-api";

/** Free-text tags: type and press Enter or comma, or tap a suggestion. */
export function TagInput({
	tags,
	onChange,
}: {
	tags: string[];
	onChange: (tags: string[]) => void;
}) {
	const id = useId();
	const [text, setText] = useState("");
	const [popular, setPopular] = useState<string[]>([]);
	const [hint, setHint] = useState<string | null>(null);
	const full = tags.length >= MAX_TAGS;

	// Popular tags that start with what is typed, fetched after a short pause.
	useEffect(() => {
		const t = window.setTimeout(() => {
			popularTags(text.trim())
				.then((r) => setPopular(r.tags.map((x) => x.tag)))
				.catch(() => setPopular([]));
		}, 250);
		return () => window.clearTimeout(t);
	}, [text]);

	function add(raw: string) {
		const tag = normaliseTag(raw);
		if (!tag) {
			if (raw.trim()) setHint("Tag 2–24 karakter, huruf dan angka saja.");
			return;
		}
		setHint(null);
		setText("");
		if (!tags.includes(tag) && !full) onChange([...tags, tag]);
	}

	function onKey(e: KeyboardEvent<HTMLInputElement>) {
		if (e.key === "Enter" || e.key === ",") {
			e.preventDefault();
			add(text);
		} else if (e.key === "Backspace" && text === "" && tags.length > 0) {
			onChange(tags.slice(0, -1));
		}
	}

	const typed = normaliseTag(text) ?? "";
	const suggestions = [...new Set([...popular, ...SUGGESTED_TAGS])]
		.filter((t) => !tags.includes(t) && (!typed || t.startsWith(typed)))
		.slice(0, 8);

	return (
		<div className="group flex flex-col gap-1.5 text-sm">
			<label htmlFor={id} className="flex justify-between font-semibold">
				Tag
				<span className="font-mono font-normal text-ink-500 text-xs">
					{tags.length}/{MAX_TAGS}
				</span>
			</label>
			<div className="flex flex-wrap items-center gap-1.5 rounded-control bg-ink-800 p-2 pl-3 focus-within:outline focus-within:outline-2 focus-within:outline-sun focus-within:outline-offset-2">
				<Hash
					aria-hidden="true"
					className="h-[18px] w-[18px] shrink-0 text-ink-500 transition-colors group-focus-within:text-sun"
				/>
				{tags.map((t) => (
					<span
						key={t}
						className="inline-flex h-7 items-center gap-1 rounded-full bg-paper pr-1 pl-2.5 font-semibold text-ink-950 text-xs"
					>
						#{t}
						<button
							type="button"
							onClick={() => onChange(tags.filter((x) => x !== t))}
							aria-label={`Hapus tag ${t}`}
							className="flex h-5 w-5 items-center justify-center rounded-full hover:bg-ink-950/10"
						>
							×
						</button>
					</span>
				))}
				{!full && (
					<input
						id={id}
						value={text}
						onChange={(e) => {
							const v = e.target.value;
							if (v.endsWith(",")) add(v.slice(0, -1));
							else setText(v);
						}}
						onKeyDown={onKey}
						onBlur={() => text.trim() && add(text)}
						maxLength={30}
						enterKeyHint="done"
						placeholder={tags.length ? "Tambah tag…" : "Contoh: kuliner, macet"}
						className="h-7 min-w-[8ch] flex-1 bg-transparent px-1 text-base placeholder:text-ink-500 focus-visible:outline-none"
					/>
				)}
			</div>
			{hint && <p className="text-coral text-xs">{hint}</p>}
			{!full && suggestions.length > 0 && (
				<div className="flex flex-wrap gap-1">
					{suggestions.map((t) => (
						<button
							key={t}
							type="button"
							onClick={() => add(t)}
							className="inline-flex h-7 items-center rounded-full bg-ink-800 px-2.5 text-ink-500 text-xs hover:text-paper"
						>
							+ {t}
						</button>
					))}
				</div>
			)}
		</div>
	);
}
