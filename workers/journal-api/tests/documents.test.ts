import { describe, expect, test } from "vitest";
import { deriveContentText, validateDocument } from "../src/entries/document";
import {
  createEntrySchema,
  editableEntrySchema,
} from "../src/entries/contracts";

const document = (blocks: unknown[] = []) => ({
  schemaVersion: 1,
  style: { paper: "warm", font: "serif" },
  blocks,
});
const editable = {
  title: "",
  entryDate: "2024-02-29",
  timezone: "Asia/Jakarta",
  document: document(),
};

describe("closed document V1", () => {
  test("preserves every supported block and derives prose and captions only", () => {
    const input = document([
      { type: "heading", level: 2, text: "Morning" },
      { type: "paragraph", text: "Café 🌸" },
      { type: "quote", text: "Remember this" },
      { type: "divider" },
      {
        type: "image",
        assetId: "10000000-0000-4000-8000-000000000001",
        caption: "The garden",
      },
      { type: "sticker", stickerId: "heart" },
    ]);
    expect(validateDocument(input)).toEqual(input);
    expect(deriveContentText(validateDocument(input))).toBe(
      "Morning\nCafé 🌸\nRemember this\nThe garden",
    );
  });
  test.each([
    { ...document(), schemaVersion: 2 },
    document([{ type: "html", html: "<script>alert(1)</script>" }]),
    document([{ type: "paragraph", text: "safe", html: "<b>unsafe</b>" }]),
    document([
      { type: "image", url: "https://example.test/image.jpg", caption: "" },
    ]),
    document([{ type: "heading", level: 4, text: "Heading" }]),
    document([{ type: "sticker", stickerId: "remote" }]),
    {
      ...document(),
      style: { paper: "warm", font: "serif", css: "color:red" },
    },
    { ...document(), style: { paper: "custom", font: "serif" } },
    { ...document(), content_text: "forged" },
  ])("rejects HTML, unknown blocks, styles and versions %#", (input) => {
    expect(() => validateDocument(input)).toThrow();
  });
  test("counts Unicode code points rather than UTF16 code units", () => {
    expect(() =>
      validateDocument(
        document([{ type: "paragraph", text: "🌸".repeat(50_000) }]),
      ),
    ).not.toThrow();
    expect(() =>
      validateDocument(
        document([{ type: "paragraph", text: "🌸".repeat(50_001) }]),
      ),
    ).toThrow();
    expect(() =>
      validateDocument(
        document([
          { type: "paragraph", text: "a".repeat(49_501) },
          {
            type: "image",
            assetId: "10000000-0000-4000-8000-000000000001",
            caption: "b".repeat(500),
          },
        ]),
      ),
    ).toThrow();
  });
  test("enforces serialized UTF8 bytes independently from the code point limit", () => {
    expect(() =>
      validateDocument(
        document([{ type: "paragraph", text: "\u0000".repeat(44_000) }]),
      ),
    ).toThrow();
  });
  test("enforces blocks, images, uniqueness and caption limits at boundaries", () => {
    expect(() =>
      validateDocument(
        document(Array.from({ length: 200 }, () => ({ type: "divider" }))),
      ),
    ).not.toThrow();
    expect(() =>
      validateDocument(
        document(Array.from({ length: 201 }, () => ({ type: "divider" }))),
      ),
    ).toThrow();
    const images = Array.from({ length: 21 }, (_, n) => ({
      type: "image",
      assetId: `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
      caption: "",
    }));
    expect(() => validateDocument(document(images.slice(0, 20)))).not.toThrow();
    expect(() => validateDocument(document(images))).toThrow();
    expect(() => validateDocument(document([images[0], images[0]]))).toThrow();
    expect(() =>
      validateDocument(document([{ ...images[0], caption: "🌸".repeat(500) }])),
    ).not.toThrow();
    expect(() =>
      validateDocument(document([{ ...images[0], caption: "🌸".repeat(501) }])),
    ).toThrow();
  });
});

describe("entry editable fields", () => {
  test.each([
    "2023-02-29",
    "2024-04-31",
    "2024-00-10",
    "0000-01-01",
    "2024-1-01",
    "2024-12-32",
  ])("rejects invalid calendar date %s", (entryDate) => {
    expect(
      editableEntrySchema.safeParse({ ...editable, entryDate }).success,
    ).toBe(false);
  });
  test("accepts leap day and IANA timezone but rejects fabricated timezone", () => {
    expect(editableEntrySchema.safeParse(editable).success).toBe(true);
    expect(
      editableEntrySchema.safeParse({ ...editable, timezone: "Mars/Olympus" })
        .success,
    ).toBe(false);
    expect(
      editableEntrySchema.safeParse({ ...editable, timezone: "+07:00" })
        .success,
    ).toBe(false);
  });
  test.each([
    "journalId",
    "authorId",
    "author_id",
    "content_text",
    "revision",
    "state",
    "publishedAt",
  ])("rejects client supplied %s", (key) => {
    expect(
      editableEntrySchema.safeParse({ ...editable, [key]: "forged" }).success,
    ).toBe(false);
    expect(
      createEntrySchema.safeParse({
        ...editable,
        id: "10000000-0000-4000-8000-000000000001",
        [key]: "forged",
      }).success,
    ).toBe(false);
  });
  test("allows empty draft title and up to 160 code points", () => {
    expect(
      editableEntrySchema.safeParse({ ...editable, title: "🌸".repeat(160) })
        .success,
    ).toBe(true);
    expect(
      editableEntrySchema.safeParse({ ...editable, title: "🌸".repeat(161) })
        .success,
    ).toBe(false);
  });
});
