import { AppError, invalid } from "./errors";
export async function readBytes(request: Request, limit: number) {
  const claimed = request.headers.get("content-length");
  if (claimed && Number(claimed) > limit)
    throw new AppError("PAYLOAD_TOO_LARGE", 413, "Ukuran terlalu besar.");
  if (!request.body) return new Uint8Array();
  return readStream(request.body, limit);
}
// Limits apply to bytes actually read, never a declared length.
export async function readStream(
  stream: ReadableStream<Uint8Array>,
  limit: number,
) {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > limit) {
        await reader.cancel();
        throw new AppError("PAYLOAD_TOO_LARGE", 413, "Ukuran terlalu besar.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}
export async function readJson(
  request: Request,
  allowEmpty = false,
  limit = 300 * 1024,
): Promise<unknown> {
  const bytes = await readBytes(request, limit);
  if (allowEmpty && bytes.byteLength === 0) return undefined;
  if (
    request.headers.get("content-type")?.split(";")[0].trim() !==
    "application/json"
  )
    invalid("Content-Type harus application/json.");
  try {
    return JSON.parse(
      new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes),
    ) as unknown;
  } catch {
    invalid("JSON tidak valid.");
  }
}
