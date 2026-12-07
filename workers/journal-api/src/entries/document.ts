import { z } from "zod";
import { invalid } from "../http/errors";

export function codePointLength(text: string): number {
  let count = 0;
  for (const _character of text) count++;
  return count;
}
const text = z.string();
const blockSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("paragraph"), text }).strict(),
  z
    .object({
      type: z.literal("heading"),
      level: z.union([z.literal(1), z.literal(2), z.literal(3)]),
      text,
    })
    .strict(),
  z.object({ type: z.literal("quote"), text }).strict(),
  z
    .object({
      type: z.literal("image"),
      assetId: z.string().uuid(),
      caption: text.refine((value) => codePointLength(value) <= 500),
    })
    .strict(),
  z.object({ type: z.literal("divider") }).strict(),
  z
    .object({
      type: z.literal("sticker"),
      stickerId: z.enum(["heart", "star", "flower", "sparkle"]),
    })
    .strict(),
]);
export const documentSchema = z
  .object({
    schemaVersion: z.literal(1),
    style: z
      .object({
        paper: z.enum(["plain", "warm", "rose", "sage"]),
        font: z.enum(["sans", "serif", "handwritten"]),
      })
      .strict(),
    blocks: z.array(blockSchema).max(200),
  })
  .strict()
  .superRefine((document, ctx) => {
    let points = 0,
      images = 0;
    const assets = new Set<string>();
    for (const block of document.blocks) {
      if ("text" in block) points += codePointLength(block.text);
      if (block.type === "image") {
        points += codePointLength(block.caption);
        images++;
        assets.add(block.assetId);
      }
    }
    if (points > 50_000)
      ctx.addIssue({
        code: "custom",
        message: "Document text exceeds 50,000 code points.",
      });
    if (images > 20 || assets.size !== images)
      ctx.addIssue({
        code: "custom",
        message: "Use at most 20 distinct image assets.",
      });
    if (
      new TextEncoder().encode(JSON.stringify(document)).byteLength >
      256 * 1024
    )
      ctx.addIssue({ code: "custom", message: "Document exceeds 256 KiB." });
  });
export type JournalDocumentV1 = z.infer<typeof documentSchema>;

export function validateDocument(input: unknown): JournalDocumentV1 {
  const parsed = documentSchema.safeParse(input);
  if (!parsed.success) invalid("Dokumen tidak valid.");
  return parsed.data;
}

export function deriveContentText(document: JournalDocumentV1): string {
  const text: string[] = [];
  for (const block of document.blocks) {
    if ("text" in block) text.push(block.text);
    else if (block.type === "image") text.push(block.caption);
  }
  return text.join("\n");
}

export function assertPublishable(
  title: string,
  document: JournalDocumentV1,
): void {
  if (
    !title.trim() ||
    !document.blocks.some(
      (block) =>
        ("text" in block && block.text.trim().length > 0) ||
        block.type === "image",
    )
  ) {
    invalid("Publikasi memerlukan judul dan tulisan atau gambar.");
  }
}
