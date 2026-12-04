import { type MediaItem, mediaUrl } from "@/lib/ulasan-api";

/** Attachments under a post: one fills the width, more sit in a 2-column grid. */
export function MediaGrid({ media }: { media: MediaItem[] }) {
	if (media.length === 0) return null;
	const single = media.length === 1;
	return (
		<div className={`mt-3 grid gap-1.5 ${single ? "" : "grid-cols-2"}`}>
			{media.map((m) => (
				<div
					key={m.id}
					className="overflow-hidden rounded-control bg-ink-950"
					style={
						single
							? { aspectRatio: `${m.width} / ${m.height}`, maxHeight: 520 }
							: { aspectRatio: "1" }
					}
				>
					{m.kind === "image" ? (
						<a href={mediaUrl(m.id)} target="_blank" rel="noreferrer">
							<img
								src={mediaUrl(m.id)}
								alt=""
								loading="lazy"
								width={m.width}
								height={m.height}
								className={`h-full w-full ${single ? "object-contain" : "object-cover"}`}
							/>
						</a>
					) : (
						// User clips have no caption files.
						// biome-ignore lint/a11y/useMediaCaption: anonymous uploads carry no captions
						<video
							src={`${mediaUrl(m.id)}#t=0.1`}
							controls
							playsInline
							preload="metadata"
							className="h-full w-full bg-black object-contain"
						/>
					)}
				</div>
			))}
		</div>
	);
}
