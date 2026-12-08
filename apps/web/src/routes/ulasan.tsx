import { createFileRoute } from "@tanstack/react-router";
import { MapPin, PenLine, Search } from "lucide-react";
import {
	type FormEvent,
	lazy,
	Suspense,
	useCallback,
	useEffect,
	useId,
	useRef,
	useState,
} from "react";
import { MediaGrid } from "@/components/media-grid";
import { type Attachment, MediaPicker } from "@/components/media-picker";
import { ReactionBar } from "@/components/reaction-bar";
import { RollText } from "@/components/roll-text";
import { TagInput } from "@/components/tag-input";
import { TagPicker } from "@/components/tag-picker";
import { Turnstile } from "@/components/turnstile";
import {
	createPost,
	type Filters,
	listPins,
	listPosts,
	type Pin,
	type PlaceHit,
	type Post,
	type MapPin as ReviewPin,
	reportPost,
	searchPlaces,
	timeAgo,
} from "@/lib/ulasan-api";

// MapLibre is large; load it only with the maps.
const ReviewMap = lazy(() =>
	import("@/components/ulasan-map").then((m) => ({ default: m.ReviewMap })),
);
const LocationPicker = lazy(() =>
	import("@/components/ulasan-map").then((m) => ({
		default: m.LocationPicker,
	})),
);

export const Route = createFileRoute("/ulasan")({
	component: Ulasan,
	head: () => ({ meta: [{ title: "Ulasan tempat · chill6" }] }),
});

const PLACE_MAX = 80;
const BODY_MAX = 2000;

type Feed =
	| { state: "loading" }
	| { state: "error"; message: string }
	| { state: "ready"; posts: Post[]; next: number | null; more: boolean };

const NO_FILTERS: Filters = {
	q: "",
	media: "",
	since: "30d",
	tags: [],
	sort: "new",
};

const SORT_OPTIONS: { value: Filters["sort"]; label: string }[] = [
	{ value: "new", label: "Terbaru" },
	{ value: "old", label: "Terlama" },
	{ value: "top", label: "Reaksi terbanyak" },
];

const MEDIA_OPTIONS: { value: Filters["media"]; label: string }[] = [
	{ value: "", label: "Semua" },
	{ value: "any", label: "Ada media" },
	{ value: "photo", label: "Foto" },
	{ value: "video", label: "Video" },
];
const SINCE_OPTIONS: { value: Filters["since"]; label: string }[] = [
	{ value: "1d", label: "24 jam" },
	{ value: "7d", label: "7 hari" },
	{ value: "30d", label: "30 hari" },
];

function useIsDesktop() {
	const query = "(min-width: 1024px)";
	const [desktop, setDesktop] = useState(
		() => window.matchMedia(query).matches,
	);
	useEffect(() => {
		const mq = window.matchMedia(query);
		const onChange = () => setDesktop(mq.matches);
		mq.addEventListener("change", onChange);
		return () => mq.removeEventListener("change", onChange);
	}, []);
	return desktop;
}

function Ulasan() {
	const [feed, setFeed] = useState<Feed>({ state: "loading" });
	const [filters, setFilters] = useState<Filters>(NO_FILTERS);
	const [query, setQuery] = useState(""); // what is typed; applied after a pause
	const request = useRef(0);
	const desktop = useIsDesktop();
	const sheet = useRef<HTMLDialogElement>(null);
	const mapBox = useRef<HTMLDivElement>(null);
	const [focus, setFocus] = useState<{ id: number; n: number } | null>(null);
	const [pins, setPins] = useState<ReviewPin[]>([]);

	// Apply typed search 300 ms after the last keystroke.
	useEffect(() => {
		const t = window.setTimeout(
			() => setFilters((f) => (f.q === query ? f : { ...f, q: query })),
			300,
		);
		return () => window.clearTimeout(t);
	}, [query]);

	const load = useCallback(() => {
		const id = ++request.current;
		setFeed({ state: "loading" });
		listPosts(filters)
			.then(({ posts, next }) => {
				if (id === request.current)
					setFeed({ state: "ready", posts, next, more: false });
			})
			.catch((e: Error) => {
				if (id === request.current)
					setFeed({ state: "error", message: e.message });
			});
	}, [filters]);
	useEffect(() => {
		load();
	}, [load]);

	// Map pins for the same filters, independent of timeline paging.
	useEffect(() => {
		const ctrl = new AbortController();
		listPins(filters, ctrl.signal)
			.then(({ pins }) => setPins(pins))
			.catch(() => {
				if (!ctrl.signal.aborted) setPins([]);
			});
		return () => ctrl.abort();
	}, [filters]);

	async function loadMore() {
		if (feed.state !== "ready" || !feed.next) return;
		const id = request.current;
		setFeed({ ...feed, more: true });
		try {
			const page = await listPosts(filters, feed.next);
			if (id !== request.current) return;
			setFeed({
				state: "ready",
				posts: [...feed.posts, ...page.posts],
				next: page.next,
				more: false,
			});
		} catch {
			if (id === request.current) setFeed({ ...feed, more: false });
		}
	}

	function posted(post: Post) {
		if (typeof post.lat === "number" && typeof post.lng === "number") {
			const pin: ReviewPin = {
				id: post.id,
				place: post.place,
				excerpt: post.body.slice(0, 140),
				lat: post.lat,
				lng: post.lng,
			};
			setPins((ps) => [pin, ...ps]);
		}
		setFeed((f) =>
			f.state === "ready"
				? { ...f, posts: [post, ...f.posts] }
				: { state: "ready", posts: [post], next: null, more: false },
		);
		sheet.current?.close();
	}

	const filtered =
		filters.q !== "" ||
		filters.media !== "" ||
		filters.since !== "30d" ||
		filters.tags.length > 0;
	const composer = <Composer onPosted={posted} />;

	return (
		<div className="mx-auto max-w-6xl px-3 pb-24 lg:pb-0">
			<section className="px-3 pt-16 pb-8">
				<p className="font-mono text-ink-500 text-xs">
					( tanpa nama · tanpa bintang )
				</p>
				<h1 className="mt-2 font-black text-[clamp(48px,10vw,112px)] leading-[0.85] tracking-[-0.07em]">
					Ulasan tempat
				</h1>
				<p className="mt-4 max-w-[48ch] text-ink-500 text-sm leading-relaxed">
					Ceritakan pengalamanmu di suatu tempat. Kamu dapat nama samaran yang
					sama di perangkat ini, tanpa akun.
				</p>
			</section>

			<div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_380px]">
				{desktop && (
					<section className="sticky top-24 order-last rounded-panel bg-ink-900 p-6">
						{composer}
					</section>
				)}

				<section
					className="min-w-0 rounded-panel bg-ink-900 p-3 sm:p-6"
					aria-label="Timeline ulasan"
				>
					<div className="mb-4 flex flex-col gap-3">
						<label className="group relative block">
							<span className="sr-only">Cari ulasan</span>
							<input
								type="search"
								value={query}
								onChange={(e) => setQuery(e.target.value)}
								maxLength={80}
								placeholder="Cari tempat atau cerita…"
								className="h-11 w-full rounded-control bg-ink-800 pr-3 pl-10 text-base placeholder:text-ink-500"
							/>
							<Search
								aria-hidden="true"
								className="-translate-y-1/2 pointer-events-none absolute top-1/2 left-3 h-5 w-5 text-ink-500 transition-colors group-focus-within:text-sun"
							/>
						</label>
						<Chips
							label="Urutkan"
							options={SORT_OPTIONS}
							value={filters.sort}
							onChange={(sort) => setFilters((f) => ({ ...f, sort }))}
						/>
						<div className="flex flex-wrap items-center gap-x-4 gap-y-2">
							<Chips
								label="Media"
								options={MEDIA_OPTIONS}
								value={filters.media}
								onChange={(media) => setFilters((f) => ({ ...f, media }))}
							/>
							<Chips
								label="Waktu"
								options={SINCE_OPTIONS}
								value={filters.since}
								onChange={(since) => setFilters((f) => ({ ...f, since }))}
							/>
						</div>
						<TagPicker
							value={filters.tags}
							onChange={(tags) => setFilters((f) => ({ ...f, tags }))}
						/>
					</div>

					<div ref={mapBox} className="scroll-mt-24">
						<Suspense
							fallback={
								<div className="mb-4 h-64 animate-pulse rounded-card bg-ink-800 sm:h-80" />
							}
						>
							<ReviewMap
								pins={pins}
								loaded={
									new Set(
										feed.state === "ready" ? feed.posts.map((p) => p.id) : [],
									)
								}
								focus={focus}
							/>
						</Suspense>
					</div>

					{feed.state === "loading" && <Skeleton />}
					{feed.state === "error" && (
						<div className="rounded-card bg-ink-800 p-4">
							<p className="font-semibold">Timeline gagal dimuat.</p>
							<p className="mt-1 text-ink-500 text-sm">{feed.message}</p>
							<button
								type="button"
								onClick={load}
								className="mt-3 inline-flex h-9 items-center rounded-control bg-paper px-3.5 font-semibold text-ink-950 text-sm"
							>
								<RollText>Coba lagi</RollText>
							</button>
						</div>
					)}
					{feed.state === "ready" && feed.posts.length === 0 && (
						<div className="rounded-card bg-ink-800 p-4">
							{filtered ? (
								<>
									<p className="font-semibold">Tidak ada ulasan yang cocok.</p>
									<p className="mt-1 text-ink-500 text-sm">
										Coba kata lain atau longgarkan filter.
									</p>
									<button
										type="button"
										onClick={() => {
											setQuery("");
											setFilters((f) => ({ ...NO_FILTERS, sort: f.sort }));
										}}
										className="mt-3 inline-flex h-9 items-center rounded-control bg-paper px-3.5 font-semibold text-ink-950 text-sm"
									>
										<RollText>Hapus filter</RollText>
									</button>
								</>
							) : (
								<>
									<p className="font-semibold">Belum ada ulasan.</p>
									<p className="mt-1 text-ink-500 text-sm">
										Jadi yang pertama menulis.
									</p>
								</>
							)}
						</div>
					)}
					{feed.state === "ready" && feed.posts.length > 0 && (
						<ol className="flex flex-col gap-2">
							{feed.posts.map((p) => (
								<PostItem
									key={p.id}
									post={p}
									onTag={(tag) => {
										setFilters((f) =>
											f.tags.includes(tag)
												? f
												: { ...f, tags: [...f.tags, tag] },
										);
										window.scrollTo({ top: 0, behavior: "smooth" });
									}}
									onShowOnMap={() => {
										setFocus((f) => ({ id: p.id, n: (f?.n ?? 0) + 1 }));
										mapBox.current?.scrollIntoView({
											behavior: "smooth",
											block: "start",
										});
									}}
								/>
							))}
						</ol>
					)}
					{feed.state === "ready" && feed.next && (
						<button
							type="button"
							onClick={loadMore}
							disabled={feed.more}
							className="mt-3 inline-flex h-9 items-center rounded-control bg-ink-800 px-3.5 font-semibold text-sm disabled:opacity-50"
						>
							<RollText>{feed.more ? "Memuat…" : "Muat lebih banyak"}</RollText>
						</button>
					)}
				</section>
			</div>

			{!desktop && (
				<>
					<button
						type="button"
						onClick={() => sheet.current?.showModal()}
						className="fixed right-4 bottom-[max(16px,env(safe-area-inset-bottom))] z-30 inline-flex h-12 items-center gap-2 rounded-full bg-sun px-5 font-semibold text-ink-950 shadow-[0_8px_24px_rgba(0,0,0,0.45)]"
					>
						<span aria-hidden="true" className="text-xl leading-none">
							+
						</span>
						Tulis ulasan
					</button>
					{/* biome-ignore lint/a11y/useKeyWithClickEvents: backdrop tap only; Esc already closes a modal dialog */}
					<dialog
						ref={sheet}
						aria-label="Tulis ulasan"
						className="m-0 mt-auto max-h-[92svh] w-full max-w-none overflow-y-auto rounded-t-panel bg-ink-900 p-4 pb-[max(16px,env(safe-area-inset-bottom))] text-paper backdrop:bg-black/60"
						onClick={(e) => {
							// Tap on the dimmed backdrop closes the sheet.
							if (e.target === e.currentTarget) e.currentTarget.close();
						}}
					>
						<div className="mb-2 flex justify-end">
							<button
								type="button"
								onClick={() => sheet.current?.close()}
								className="inline-flex h-9 items-center rounded-control bg-ink-800 px-3 font-semibold text-sm"
							>
								Tutup
							</button>
						</div>
						{composer}
					</dialog>
				</>
			)}
		</div>
	);
}

function Chips<T extends string>({
	label,
	options,
	value,
	onChange,
}: {
	label: string;
	options: { value: T; label: string }[];
	value: T;
	onChange: (value: T) => void;
}) {
	return (
		<fieldset className="flex min-w-0 max-w-full items-center gap-1">
			<legend className="sr-only">{label}</legend>
			<span
				aria-hidden="true"
				className="w-16 shrink-0 font-mono text-ink-500 text-xs"
			>
				{label}
			</span>
			<div className="no-scrollbar flex min-w-0 gap-1 overflow-x-auto">
				{options.map((o) => (
					<button
						key={o.value || "all"}
						type="button"
						aria-pressed={value === o.value}
						onClick={() => onChange(o.value)}
						className="inline-flex h-8 shrink-0 items-center rounded-full bg-ink-800 px-3 font-semibold text-xs aria-pressed:bg-paper aria-pressed:text-ink-950"
					>
						{o.label}
					</button>
				))}
			</div>
		</fieldset>
	);
}

function Composer({ onPosted }: { onPosted: (post: Post) => void }) {
	const [place, setPlace] = useState("");
	const [body, setBody] = useState("");
	const [sending, setSending] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [done, setDone] = useState(false);
	const [token, setToken] = useState<string | null>(null);
	const [resetKey, setResetKey] = useState(0);
	const [attachments, setAttachments] = useState<Attachment[]>([]);
	const [tags, setTags] = useState<string[]>([]);
	const [pin, setPin] = useState<Pin | null>(null);
	const [picking, setPicking] = useState(false); // map shown
	const [typed, setTyped] = useState(""); // what the writer typed, for place search
	const [hits, setHits] = useState<PlaceHit[]>([]);
	const hintId = useId();

	// Search OpenStreetMap places 350 ms after the writer stops typing.
	useEffect(() => {
		const q = typed.trim();
		if (q.length < 3) {
			setHits([]);
			return;
		}
		const ctrl = new AbortController();
		const t = window.setTimeout(() => {
			searchPlaces(q, ctrl.signal)
				.then(setHits)
				.catch(() => setHits([]));
		}, 350);
		return () => {
			window.clearTimeout(t);
			ctrl.abort();
		};
	}, [typed]);

	function choose(hit: PlaceHit) {
		setPlace(hit.name);
		setPin({ lat: hit.lat, lng: hit.lng });
		setPicking(true);
		setTyped("");
		setHits([]);
	}

	const pending = attachments.some(
		(a) => a.state === "compressing" || a.state === "uploading",
	);
	const failed = attachments.some((a) => a.state === "error");

	async function submit(e: FormEvent) {
		e.preventDefault();
		if (pending) {
			setError("Tunggu lampiran selesai diunggah.");
			return;
		}
		if (failed) {
			setError("Hapus lampiran yang gagal dulu.");
			return;
		}
		if (!token) {
			setError("Tunggu verifikasi selesai di bawah, lalu kirim.");
			return;
		}
		setError(null);
		setDone(false);
		setSending(true);
		try {
			const ids = attachments.flatMap((a) => (a.media ? [a.media.id] : []));
			const { post } = await createPost(place, body, token, ids, tags, pin);
			onPosted(post);
			setPlace("");
			setBody("");
			setAttachments([]);
			setTags([]);
			setPin(null);
			setPicking(false);
			setDone(true);
		} catch (err) {
			setError((err as Error).message);
		} finally {
			setSending(false);
			// A Turnstile token works once; fetch a new one for the next submit.
			setResetKey((k) => k + 1);
		}
	}

	const field =
		"w-full rounded-control bg-ink-800 px-3 py-2 text-base placeholder:text-ink-500";
	// Leading icon inside a field; lights up while the field has focus.
	const fieldIcon =
		"-translate-y-1/2 pointer-events-none absolute top-1/2 left-3 h-[18px] w-[18px] text-ink-500 transition-colors group-focus-within:text-sun";

	return (
		<form onSubmit={submit} className="flex flex-col gap-4">
			<h2 className="font-extrabold text-2xl tracking-[-0.045em]">
				Tulis ulasan
			</h2>
			<div className="flex flex-col gap-1.5 text-sm">
				<label className="group flex flex-col gap-1.5">
					<span className="font-semibold">Tempat</span>
					<span className="relative">
						<MapPin aria-hidden="true" className={fieldIcon} />
						<input
							value={place}
							onChange={(e) => {
								setPlace(e.target.value);
								setTyped(e.target.value);
							}}
							onKeyDown={(e) => {
								if (e.key === "Escape") setHits([]);
							}}
							maxLength={PLACE_MAX}
							minLength={2}
							required
							autoComplete="off"
							aria-describedby={hintId}
							placeholder="Contoh: Stasiun Manggarai"
							className={`${field} pl-10`}
						/>
					</span>
				</label>
				{hits.length > 0 && (
					<ul
						aria-label="Tempat yang cocok"
						className="flex flex-col overflow-hidden rounded-control bg-ink-800"
					>
						{hits.map((h) => (
							<li key={`${h.name}|${h.area}`}>
								<button
									type="button"
									onClick={() => choose(h)}
									className="flex w-full flex-col items-start px-3 py-2 text-left hover:bg-ink-700 focus-visible:bg-ink-700"
								>
									<span className="font-semibold">{h.name}</span>
									{h.area && (
										<span className="text-ink-500 text-xs">{h.area}</span>
									)}
								</button>
							</li>
						))}
					</ul>
				)}
				<p
					id={hintId}
					className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-ink-500 text-xs"
				>
					{pin
						? "( pin terpasang · tap atau geser untuk memindah )"
						: "( pin di peta opsional )"}
					{!picking && (
						<button
							type="button"
							onClick={() => setPicking(true)}
							className="text-sun hover:underline"
						>
							Tandai di peta
						</button>
					)}
					{(pin || picking) && (
						<button
							type="button"
							onClick={() => {
								setPin(null);
								setPicking(false);
							}}
							className="hover:text-paper"
						>
							{pin ? "Hapus pin" : "Tutup peta"}
						</button>
					)}
				</p>
				{picking && (
					<Suspense
						fallback={
							<div className="h-48 animate-pulse rounded-control bg-ink-800" />
						}
					>
						<LocationPicker pin={pin} onChange={setPin} />
					</Suspense>
				)}
			</div>
			<label className="group flex flex-col gap-1.5 text-sm">
				<span className="flex justify-between font-semibold">
					Ceritamu
					<span className="font-mono font-normal text-ink-500 text-xs">
						{body.length}/{BODY_MAX}
					</span>
				</span>
				<span className="relative">
					<PenLine
						aria-hidden="true"
						className="pointer-events-none absolute top-2.5 left-3 h-[18px] w-[18px] text-ink-500 transition-colors group-focus-within:text-sun"
					/>
					<textarea
						value={body}
						onChange={(e) => setBody(e.target.value)}
						maxLength={BODY_MAX}
						minLength={10}
						required
						rows={5}
						placeholder="Apa yang kamu alami di sana?"
						className={`${field} block resize-y pl-10`}
					/>
				</span>
			</label>
			<TagInput tags={tags} onChange={setTags} />
			<MediaPicker
				items={attachments}
				update={setAttachments}
				disabled={sending}
			/>
			<p className="text-ink-500 text-xs leading-relaxed">
				Jangan tulis nomor telepon, e-mail, tautan, atau menyerang orang.
				Tulisan yang dilaporkan beberapa orang akan disembunyikan.
			</p>
			<Turnstile onToken={setToken} resetKey={resetKey} />
			{error && (
				<p
					role="alert"
					className="rounded-control bg-coral/15 px-3 py-2 text-coral text-sm"
				>
					{error}
				</p>
			)}
			{done && (
				<output className="text-sm text-sun">Terkirim. Terima kasih!</output>
			)}
			<button
				type="submit"
				disabled={sending || pending}
				className="inline-flex h-10 w-fit items-center rounded-control bg-sun px-4 font-semibold text-ink-950 text-sm disabled:opacity-60"
			>
				<RollText>
					{sending
						? "Mengirim…"
						: pending
							? "Menyiapkan lampiran…"
							: "Kirim ulasan"}
				</RollText>
			</button>
		</form>
	);
}

function PostItem({
	post,
	onTag,
	onShowOnMap,
}: {
	post: Post;
	onTag: (tag: string) => void;
	onShowOnMap: () => void;
}) {
	const [reported, setReported] = useState(false);

	async function report() {
		setReported(true);
		try {
			await reportPost(post.id);
		} catch {
			setReported(false);
		}
	}

	return (
		<li
			id={`ulasan-${post.id}`}
			className="scroll-mt-24 rounded-card bg-ink-800 p-4"
		>
			<div className="flex flex-wrap items-center gap-2 font-mono text-ink-500 text-xs">
				{typeof post.lat === "number" ? (
					<button
						type="button"
						onClick={onShowOnMap}
						title="Lihat di peta"
						className="inline-flex items-center gap-1 rounded-full bg-paper px-2 py-0.5 font-sans font-semibold text-ink-950 [overflow-wrap:anywhere] hover:bg-sun"
					>
						<MapPin aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
						{post.place}
						<span className="sr-only">, lihat di peta</span>
					</button>
				) : (
					<span className="rounded-full bg-paper px-2 py-0.5 font-sans font-semibold text-ink-950 [overflow-wrap:anywhere]">
						{post.place}
					</span>
				)}
				<span>{post.handle}</span>
				<span aria-hidden="true">·</span>
				<time dateTime={new Date(post.createdAt).toISOString()}>
					{timeAgo(post.createdAt)}
				</time>
			</div>
			<p className="mt-2 whitespace-pre-line text-[15px] leading-relaxed [overflow-wrap:anywhere]">
				{post.body}
			</p>
			<MediaGrid media={post.media ?? []} />
			{post.tags?.length > 0 && (
				<div className="mt-3 flex flex-wrap gap-1">
					{post.tags.map((t) => (
						<button
							key={t}
							type="button"
							onClick={() => onTag(t)}
							className="font-mono text-sun text-xs hover:underline"
						>
							#{t}
						</button>
					))}
				</div>
			)}
			<ReactionBar
				postId={post.id}
				initial={post.reactions ?? { counts: {}, mine: [] }}
			/>
			<button
				type="button"
				onClick={report}
				disabled={reported}
				className="mt-3 font-mono text-ink-500 text-xs hover:text-paper disabled:hover:text-ink-500"
			>
				{reported ? "Dilaporkan, terima kasih" : "Laporkan"}
			</button>
		</li>
	);
}

function Skeleton() {
	return (
		<div className="flex flex-col gap-2">
			{[0, 1, 2].map((i) => (
				<div key={i} className="h-28 animate-pulse rounded-card bg-ink-800" />
			))}
		</div>
	);
}
