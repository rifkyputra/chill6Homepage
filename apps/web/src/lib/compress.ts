/**
 * Shrinks media in the browser before upload:
 * photos to WebP (JPEG where the browser can't encode WebP), longest side 2048 px;
 * videos to 720p H.264 + AAC MP4 with the index at the front, via WebCodecs (mediabunny).
 */

export const MAX_INPUT_BYTES = 100 * 1024 * 1024;
export const MAX_VIDEO_SECONDS = 120;
const MAX_IMAGE_SIDE = 2048;
const VIDEO_SHORT_SIDE = 720;

export interface Compressed {
	blob: Blob;
	kind: "image" | "video";
	width: number;
	height: number;
}

export class MediaError extends Error {}

export async function compress(
	file: File,
	onProgress: (fraction: number) => void,
): Promise<Compressed> {
	if (file.size > MAX_INPUT_BYTES)
		throw new MediaError("File lebih dari 100 MB.");
	if (file.type.startsWith("image/")) return compressImage(file);
	if (file.type.startsWith("video/")) return compressVideo(file, onProgress);
	throw new MediaError("Hanya foto atau video.");
}

async function compressImage(file: File): Promise<Compressed> {
	let bitmap: ImageBitmap;
	try {
		bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
	} catch {
		throw new MediaError(
			"Foto ini tidak bisa dibuka. Coba format JPG atau PNG.",
		);
	}
	const scale = Math.min(
		1,
		MAX_IMAGE_SIDE / Math.max(bitmap.width, bitmap.height),
	);
	const width = Math.round(bitmap.width * scale);
	const height = Math.round(bitmap.height * scale);
	const canvas = document.createElement("canvas");
	canvas.width = width;
	canvas.height = height;
	canvas.getContext("2d")?.drawImage(bitmap, 0, 0, width, height);
	bitmap.close();

	const encode = (type: string, quality: number) =>
		new Promise<Blob | null>((resolve) =>
			canvas.toBlob(resolve, type, quality),
		);
	let blob = await encode("image/webp", 0.82);
	// Safari can't encode WebP and silently returns PNG.
	if (!blob || blob.type !== "image/webp")
		blob = await encode("image/jpeg", 0.85);
	if (!blob) throw new MediaError("Foto gagal dikompres.");
	return { blob, kind: "image", width, height };
}

async function compressVideo(
	file: File,
	onProgress: (fraction: number) => void,
): Promise<Compressed> {
	if (typeof VideoEncoder === "undefined")
		throw new MediaError(
			"Browser ini belum bisa mengompres video. Coba Chrome atau Safari terbaru.",
		);

	const mb = await import("mediabunny");
	const input = new mb.Input({
		source: new mb.BlobSource(file),
		formats: mb.ALL_FORMATS,
	});
	let track: Awaited<ReturnType<typeof input.getPrimaryVideoTrack>>;
	let duration: number;
	try {
		track = await input.getPrimaryVideoTrack();
		duration = await input.computeDuration();
	} catch {
		throw new MediaError("Video ini tidak bisa dibaca.");
	}
	if (!track) throw new MediaError("File ini tidak berisi video.");
	if (duration > MAX_VIDEO_SECONDS + 0.5)
		throw new MediaError(`Video maksimal ${MAX_VIDEO_SECONDS / 60} menit.`);
	if (!(await mb.canEncodeVideo("avc")))
		throw new MediaError(
			"Browser ini belum bisa mengompres video. Coba Chrome atau Safari terbaru.",
		);

	const landscape = track.displayWidth >= track.displayHeight;
	const short = Math.min(track.displayWidth, track.displayHeight);
	const size =
		short > VIDEO_SHORT_SIDE
			? landscape
				? { height: VIDEO_SHORT_SIDE }
				: { width: VIDEO_SHORT_SIDE }
			: {};

	const output = new mb.Output({
		format: new mb.Mp4OutputFormat({ fastStart: "in-memory" }),
		target: new mb.BufferTarget(),
	});
	const conversion = await mb.Conversion.init({
		input,
		output,
		tracks: "primary",
		video: {
			...size,
			codec: "avc",
			bitrate: 2_000_000,
			frameRate: 30,
			allowRotationMetadata: false,
		},
		audio: { codec: "aac", bitrate: 96_000 },
		showWarnings: false,
	});
	if (!conversion.isValid)
		throw new MediaError("Video ini tidak bisa dikompres di browser ini.");
	conversion.onProgress = onProgress;
	await conversion.execute();

	const buffer = output.target.buffer;
	if (!buffer) throw new MediaError("Video gagal dikompres.");
	const out = new mb.Input({
		source: new mb.BufferSource(buffer),
		formats: mb.ALL_FORMATS,
	});
	const outTrack = await out.getPrimaryVideoTrack();
	return {
		blob: new Blob([buffer], { type: "video/mp4" }),
		kind: "video",
		width: outTrack?.displayWidth ?? track.displayWidth,
		height: outTrack?.displayHeight ?? track.displayHeight,
	};
}
