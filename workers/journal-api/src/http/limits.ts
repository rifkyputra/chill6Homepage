import { AppError } from "./errors";
export async function consumeLimit(
  db: D1Database,
  key: string,
  max: number,
  windowMs: number,
  now: number,
): Promise<void> {
  const window = Math.floor(now / windowMs);
  const result = await db
    .prepare(
      "INSERT INTO request_limits(key,count,expires_at) VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1 WHERE count<? RETURNING count",
    )
    .bind(`${key}:${window}`, (window + 1) * windowMs, max)
    .first<{ count: number }>();
  if (!result)
    throw new AppError(
      "RATE_LIMITED",
      429,
      "Terlalu banyak permintaan. Coba lagi nanti.",
    );
}
