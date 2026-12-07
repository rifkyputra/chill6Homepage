export type JournalView = "day" | "week" | "month" | "agenda";
export type DateRange = { from: string; to: string };
const DAY = 86400000;
const MIN = Date.parse("0001-01-01T00:00:00Z");
const MAX = Date.parse("9999-12-31T00:00:00Z");
const timestamp = (date: string) => Date.parse(`${date}T00:00:00Z`);
const civil = (time: number) => new Date(Math.max(MIN, Math.min(MAX, time))).toISOString().slice(0, 10);
export function validDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !value.startsWith("0000") && Number.isFinite(timestamp(value)) && civil(timestamp(value)) === value;
}
export const addDays = (date: string, days: number): string => civil(timestamp(date) + days * DAY);
export function shiftPeriod(view: JournalView, date: string, direction: number): string {
  if (view === "day" || view === "week") return addDays(date, direction * (view === "week" ? 7 : 1));
  const value = new Date(timestamp(date));
  const day = value.getUTCDate();
  value.setUTCDate(1);
  value.setUTCMonth(value.getUTCMonth() + direction);
  if (value.getTime() < MIN || value.getTime() > MAX) return civil(value.getTime());
  const end = new Date(value);
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  value.setUTCDate(Math.min(day, end.getUTCDate()));
  return civil(value.getTime());
}
export function calendarRange(view: JournalView, date: string): DateRange {
  if (view === "day") return { from: date, to: date };
  const weekday = (value: string) => (new Date(timestamp(value)).getUTCDay() + 6) % 7;
  if (view === "week") return { from: addDays(date, -weekday(date)), to: addDays(date, 6 - weekday(date)) };
  const from = `${date.slice(0, 7)}-01`;
  const end = new Date(timestamp(from));
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  const to = civil(end.getTime());
  return view === "agenda" ? { from, to } : { from: addDays(from, -weekday(from)), to: addDays(to, 6 - weekday(to)) };
}
export function datesBetween(from: string, to: string): string[] {
  const days: string[] = [];
  for (let time = timestamp(from), end = timestamp(to); time <= end; time += DAY) days.push(civil(time));
  return days;
}
const fullDate = new Intl.DateTimeFormat("id-ID", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const month = new Intl.DateTimeFormat("id-ID", { month: "long", year: "numeric", timeZone: "UTC" });
const shortDate = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", timeZone: "UTC" });
export const dateLabel = (date: string): string => fullDate.format(new Date(timestamp(date)));
export function periodLabel(view: JournalView, date: string): string {
  if (view === "day") return dateLabel(date);
  if (view === "week") {
    const { from, to } = calendarRange(view, date);
    return `${shortDate.format(new Date(timestamp(from)))} – ${shortDate.format(new Date(timestamp(to)))} ${to.slice(0, 4)}`;
  }
  return month.format(new Date(timestamp(date)));
}
