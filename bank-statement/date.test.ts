import { describe, it, expect, vi } from "vitest";
import { Temporal } from "@js-temporal/polyfill";
import { getCalendarMonthPeriod, getStableStatementStartDate } from "./date.ts";

describe("date utilities", () => {
  [
    ["2024-01-15", "2028-10-01", "2023-12-01"],
    ["2024-02-14", "2024-02-05", "2024-01-01"],
    ["2024-02-15", "2024-02-05", "2024-01-01"],
    ["2024-02-07", "2024-01-15", "2024-01-01"],
    ["2024-02-08", "2024-01-15", "2024-01-01"],
    ["2024-02-15", "2024-01-15", "2024-01-01"],
    ["2024-02-15", "2023-12-15", "2023-12-01"],
  ].forEach(([today, input, targetStartDate]) => {
    it(`getStableStatementStartDate today=${today} input=${input}`, () => {
      const timeSpy = vi
        .spyOn(Temporal.Now, "plainDateISO")
        .mockReturnValue(Temporal.PlainDate.from(today));
      try {
        const inputDate = Temporal.PlainDate.from(input);
        const startDate = getStableStatementStartDate(inputDate);
        expect(startDate.toString()).toBe(targetStartDate);
      } finally {
        timeSpy.mockRestore();
      }
    });
  });

  it("computes exact calendar month period including leap years", () => {
    expect(getCalendarMonthPeriod("2026-10")).toEqual({
      start: "2026-10-01",
      end: "2026-10-31",
    });
    expect(getCalendarMonthPeriod("2026-11")).toEqual({
      start: "2026-11-01",
      end: "2026-11-30",
    });
    expect(getCalendarMonthPeriod("2024-02")).toEqual({
      start: "2024-02-01",
      end: "2024-02-29",
    });
    expect(getCalendarMonthPeriod("2026-02")).toEqual({
      start: "2026-02-01",
      end: "2026-02-28",
    });
  });
});
