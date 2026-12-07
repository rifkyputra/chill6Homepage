import type { ContentfulStatusCode } from "hono/utils/http-status";
export class AppError extends Error {
  constructor(
    public code: string,
    public status: ContentfulStatusCode,
    message: string,
  ) {
    super(message);
  }
}
export function notFound(): never {
  throw new AppError("NOT_FOUND", 404, "Tidak ditemukan.");
}
export function invalid(message = "Input tidak valid."): never {
  throw new AppError("INVALID_INPUT", 400, message);
}
export function revision(header: string | undefined) {
  if (!header)
    throw new AppError("PRECONDITION_REQUIRED", 428, "Revisi diperlukan.");
  const match = /^"([1-9]\d*)"$/.exec(header);
  if (!match || !Number.isSafeInteger(Number(match[1])))
    invalid("Revisi tidak valid.");
  return Number(match[1]);
}
