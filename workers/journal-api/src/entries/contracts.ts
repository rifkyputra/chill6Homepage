import { z } from "zod";
import {
  codePointLength,
  documentSchema,
  type JournalDocumentV1,
} from "./document";

export const idSchema = z.string().uuid();
export const dateSchema = z.string().refine((value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000"))
    return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return (
    Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
});
const timezoneSchema = z
  .string()
  .max(100)
  .refine((value) => {
    if (!value || /^[+-]/.test(value)) return false;
    try {
      new Intl.DateTimeFormat("en", { timeZone: value });
      return true;
    } catch {
      return false;
    }
  });
const editableFields = {
  title: z.string().refine((value) => codePointLength(value) <= 160),
  entryDate: dateSchema,
  timezone: timezoneSchema,
  document: documentSchema,
};
export const editableEntrySchema = z.object(editableFields).strict();
export const createEntrySchema = z
  .object({ id: idSchema, ...editableFields })
  .strict();
export type EditableEntry = z.infer<typeof editableEntrySchema>;
export type CreateEntryInput = z.infer<typeof createEntrySchema>;
export interface EntryView {
  id: string;
  journalId: string;
  authorId: string;
  state: "draft" | "published";
  title: string;
  entryDate: string;
  timezone: string;
  document: JournalDocumentV1;
  revision: number;
  createdAt: number;
  updatedAt: number;
  publishedAt: number | null;
}
export interface EntrySummary {
  id: string;
  journalId: string;
  authorId: string;
  author: { userId: string; name: string };
  state: "draft" | "published";
  title: string;
  entryDate: string;
  timezone: string;
  excerpt: string;
  revision: number;
  createdAt: number;
  updatedAt: number;
  publishedAt: number | null;
}
const filterFields = {
  from: dateSchema.optional(),
  to: dateSchema.optional(),
  limit: z.number().int().min(1).max(50).default(20),
  cursor: z.string().min(1).max(2048).optional(),
};
const validRange = (value: { from?: string; to?: string }) =>
  !value.from || !value.to || value.from <= value.to;
export const timelineSchema = z
  .object(filterFields)
  .strict()
  .refine(validRange);
export const timelineUrlSchema = z
  .object({
    ...filterFields,
    limit: z
      .string()
      .regex(/^[1-9]\d*$/)
      .transform(Number)
      .pipe(z.number().int().max(50))
      .optional()
      .default(20),
  })
  .strict()
  .refine(validRange);
export const searchSchema = z
  .object({
    ...filterFields,
    query: z
      .string()
      .refine(
        (value) =>
          codePointLength(value) >= 1 &&
          codePointLength(value) <= 100 &&
          value.trim().length > 0 &&
          value.trim().split(/\s+/u).length <= 8,
      ),
  })
  .strict()
  .refine(validRange);
export type TimelineQuery = z.infer<typeof timelineSchema>;
export type SearchQuery = z.infer<typeof searchSchema>;
export const calendarSchema = z.object({
  from: dateSchema,
  to: dateSchema,
  query: searchSchema.shape.query.optional(),
}).strict().refine(value => {
  const days = (Date.parse(`${value.to}T00:00:00Z`) - Date.parse(`${value.from}T00:00:00Z`)) / 86400000;
  return days >= 0 && days < 42;
});
export type CalendarQuery = z.infer<typeof calendarSchema>;
export interface CalendarDay { date: string; count: number }
export interface EntryCursor {
  entryDate: string;
  id: string;
  fingerprint: string;
}
export const cursorSchema = z
  .object({
    entryDate: dateSchema,
    id: idSchema,
    fingerprint: z.string().regex(/^[0-9a-f]{64}$/),
  })
  .strict();
