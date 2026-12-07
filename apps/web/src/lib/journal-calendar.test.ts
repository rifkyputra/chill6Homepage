/// <reference types="bun" />
import { expect, test } from "bun:test";
import { addDays, shiftPeriod, calendarRange, datesBetween, validDate } from "./journal-calendar";

test("month navigation clamps month ends including leap February", () => {
  expect(shiftPeriod("month", "2028-01-31", 1)).toBe("2028-02-29");
  expect(shiftPeriod("agenda", "2027-03-31", -1)).toBe("2027-02-28");
  expect(shiftPeriod("month", "2026-12-15", 1)).toBe("2027-01-15");
});
test("Monday weeks cross years and Sunday belongs to the preceding week", () => {
  expect(calendarRange("week", "2027-01-03")).toEqual({ from: "2026-12-28", to: "2027-01-03" });
  expect(calendarRange("week", "2027-01-04")).toEqual({ from: "2027-01-04", to: "2027-01-10" });
});
test("month grid includes complete weeks without losing the last days", () => {
  expect(calendarRange("month", "2026-08-31")).toEqual({ from: "2026-07-27", to: "2026-09-06" });
  expect(datesBetween("2026-07-27", "2026-09-06")).toHaveLength(42);
  expect(calendarRange("agenda", "2028-02-12")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
});
test("civil dates survive DST and supported-year boundaries", () => {
  expect(addDays("2026-03-08", 1)).toBe("2026-03-09");
  expect(addDays("2026-11-01", -1)).toBe("2026-10-31");
  expect(addDays("0001-01-01", -1)).toBe("0001-01-01");
  expect(shiftPeriod("month", "9999-12-31", 1)).toBe("9999-12-31");
  expect(datesBetween("9999-12-29", "9999-12-31")).toEqual(["9999-12-29", "9999-12-30", "9999-12-31"]);
  expect(validDate("2027-02-29")).toBe(false);
  expect(validDate("2028-02-29")).toBe(true);
  expect(validDate("0000-01-01")).toBe(false);
});
