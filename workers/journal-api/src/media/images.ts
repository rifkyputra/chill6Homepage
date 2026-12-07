import { imageSize } from "image-size";
import { AppError, invalid } from "../http/errors";

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export interface VerifiedImage {
  bytes: Uint8Array;
  mime: "image/jpeg" | "image/png" | "image/webp";
  width: number;
  height: number;
}

export async function readImage(request: Request): Promise<VerifiedImage> {
  const claimedLength = request.headers.get("Content-Length");
  if (
    claimedLength !== null &&
    (!/^\d+$/.test(claimedLength) ||
      !Number.isSafeInteger(Number(claimedLength)))
  )
    invalid("Invalid Content-Length.");
  if (claimedLength !== null && Number(claimedLength) > MAX_IMAGE_BYTES)
    throw new AppError("PAYLOAD_TOO_LARGE", 413, "Image exceeds 10 MiB.");
  if (!request.body) invalid("Image body is required.");
  const reader = request.body.getReader();
  // Known-length uploads allocate only their stated size; unknown streams stay bounded.
  const buffer = new Uint8Array(
    claimedLength === null ? MAX_IMAGE_BYTES : Number(claimedLength),
  );
  let size = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      if (chunk.value.byteLength > MAX_IMAGE_BYTES - size) {
        await reader.cancel();
        throw new AppError("PAYLOAD_TOO_LARGE", 413, "Image exceeds 10 MiB.");
      }
      if (chunk.value.byteLength > buffer.byteLength - size) {
        await reader.cancel();
        invalid("Incomplete image body.");
      }
      buffer.set(chunk.value, size);
      size += chunk.value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
  if (!size || (claimedLength !== null && Number(claimedLength) !== size))
    invalid("Incomplete image body.");
  const bytes = buffer.subarray(0, size);
  let mime: VerifiedImage["mime"];
  if (signature(bytes, 0, [137, 80, 78, 71, 13, 10, 26, 10])) {
    validatePng(bytes);
    mime = "image/png";
  } else if (signature(bytes, 0, [255, 216, 255])) {
    validateJpeg(bytes);
    mime = "image/jpeg";
  } else if (ascii(bytes, 0, "RIFF") && ascii(bytes, 8, "WEBP")) {
    validateWebp(bytes);
    mime = "image/webp";
  } else {
    invalid("Only JPEG, PNG and WebP images are supported.");
  }
  const contentType = request.headers
    .get("Content-Type")
    ?.split(";", 1)[0]
    .trim()
    .toLowerCase();
  if (contentType !== mime)
    invalid("Image content does not match Content-Type.");
  // image-size is a vetted header/dimension parser, not a raster decoder. Container
  // checks below reject truncation, absent image payloads and trailing polyglots.
  try {
    const dimensions = imageSize(bytes);
    if (
      !Number.isSafeInteger(dimensions.width) ||
      !Number.isSafeInteger(dimensions.height) ||
      dimensions.width <= 0 ||
      dimensions.height <= 0 ||
      dimensions.type !== (mime === "image/jpeg" ? "jpg" : mime.slice(6))
    )
      invalid("Invalid image dimensions.");
    return { bytes, mime, width: dimensions.width, height: dimensions.height };
  } catch (error) {
    if (error instanceof AppError) throw error;
    invalid("Invalid image dimensions.");
  }
}
function signature(
  bytes: Uint8Array,
  offset: number,
  expected: readonly number[],
): boolean {
  return expected.every((value, index) => bytes[offset + index] === value);
}
function ascii(bytes: Uint8Array, offset: number, text: string): boolean {
  for (let index = 0; index < text.length; index++)
    if (bytes[offset + index] !== text.charCodeAt(index)) return false;
  return true;
}
function validatePng(bytes: Uint8Array): void {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 8,
    data = false,
    header = false;
  while (offset + 12 <= bytes.length) {
    const length = view.getUint32(offset);
    if (length > bytes.length - offset - 12) invalid("Truncated PNG chunk.");
    if (!header) {
      if (!ascii(bytes, offset + 4, "IHDR") || length !== 13)
        invalid("Invalid PNG header.");
      header = true;
    } else if (ascii(bytes, offset + 4, "IHDR"))
      invalid("Duplicate PNG header.");
    if (ascii(bytes, offset + 4, "IDAT") && length > 0) data = true;
    if (ascii(bytes, offset + 4, "IEND")) {
      if (length !== 0 || !data || offset + 12 !== bytes.length)
        invalid("Invalid PNG ending.");
      return;
    }
    offset += length + 12;
  }
  invalid("Incomplete PNG image.");
}
function validateJpeg(bytes: Uint8Array): void {
  let offset = 2,
    frame = false,
    scan = false,
    entropy = false;
  while (offset < bytes.length) {
    if (entropy) {
      while (offset < bytes.length && bytes[offset] !== 255) offset++;
    }
    if (bytes[offset++] !== 255) invalid("Invalid JPEG marker.");
    while (bytes[offset] === 255) offset++;
    if (offset >= bytes.length) invalid("Truncated JPEG marker.");
    const marker = bytes[offset++];
    if (entropy && (marker === 0 || (marker >= 0xd0 && marker <= 0xd7)))
      continue;
    entropy = false;
    if (marker === 0xd9) {
      if (!frame || !scan || offset !== bytes.length)
        invalid("Invalid JPEG ending.");
      return;
    }
    if (marker === 0 || marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7))
      invalid("Invalid JPEG marker.");
    if (marker === 1) continue;
    if (offset + 2 > bytes.length) invalid("Truncated JPEG segment.");
    const length = (bytes[offset] << 8) | bytes[offset + 1];
    if (length < 2 || length > bytes.length - offset)
      invalid("Truncated JPEG segment.");
    if (
      marker >= 0xc0 &&
      marker <= 0xcf &&
      marker !== 0xc4 &&
      marker !== 0xc8 &&
      marker !== 0xcc
    ) {
      if (
        length < 8 ||
        length !== 8 + 3 * bytes[offset + 7] ||
        bytes[offset + 7] === 0
      )
        invalid("Invalid JPEG frame.");
      frame = true;
    }
    if (marker === 0xda) {
      if (
        !frame ||
        length < 6 ||
        length !== 6 + 2 * bytes[offset + 2] ||
        bytes[offset + 2] === 0
      )
        invalid("Invalid JPEG scan.");
      scan = true;
      entropy = true;
    }
    offset += length;
  }
  invalid("Incomplete JPEG image.");
}
function validateWebp(bytes: Uint8Array): void {
  if (bytes.length < 20) invalid("Truncated WebP image.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(4, true) !== bytes.length - 8)
    invalid("Invalid WebP container length.");
  if (!webpChunks(bytes, view, 12, bytes.length, false))
    invalid("WebP image payload is missing.");
}
function webpChunks(
  bytes: Uint8Array,
  view: DataView,
  start: number,
  end: number,
  frame: boolean,
): boolean {
  let offset = start,
    payload = false;
  while (offset + 8 <= end) {
    const size = view.getUint32(offset + 4, true),
      data = offset + 8;
    const next = data + size + (size & 1);
    if (next > end) invalid("Truncated WebP chunk.");
    if (ascii(bytes, offset, "VP8 ")) {
      if (
        size < 10 ||
        (bytes[data] & 1) !== 0 ||
        !signature(bytes, data + 3, [0x9d, 0x01, 0x2a])
      )
        invalid("Invalid WebP VP8 frame.");
      payload = true;
    } else if (ascii(bytes, offset, "VP8L")) {
      if (size < 5 || bytes[data] !== 0x2f || (bytes[data + 4] & 0xe0) !== 0)
        invalid("Invalid WebP lossless frame.");
      payload = true;
    } else if (ascii(bytes, offset, "VP8X")) {
      if (frame || size !== 10) invalid("Invalid extended WebP header.");
    } else if (ascii(bytes, offset, "ANMF")) {
      if (
        frame ||
        size < 24 ||
        !webpChunks(bytes, view, data + 16, data + size, true)
      )
        invalid("Invalid WebP animation frame.");
      payload = true;
    }
    offset = next;
  }
  if (offset !== end) invalid("Invalid WebP chunk boundary.");
  return payload;
}
