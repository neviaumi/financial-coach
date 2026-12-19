import { describe, it, expect } from "vitest";
import { Temporal } from "@js-temporal/polyfill";
import {
  dateFromYearMonthCode,
  getPreviousYearMonthCode,
  InvalidYearMonthCodeError,
  resolveConsolidationYearMonth,
} from "./year-month-code.ts";

describe("year-month-code", () => {
  [["2025-01", "2025-01-01"]].forEach(([input, output]) => {
    it(`Date from year month code - ${input}`, () => {
      const date = dateFromYearMonthCode(input);
      expect(date.toString()).toBe(output);
    });
  });

  ["foo-bar", "2025M01", "2026-13", "2026-00"].forEach((input) => {
    it(`Error: Date from year month code - ${input}`, () => {
      expect(() => dateFromYearMonthCode(input)).toThrow(InvalidYearMonthCodeError);
    });
  });

  it("computes previous calendar month including year rollover", () => {
    expect(getPreviousYearMonthCode(Temporal.PlainDate.from("2026-12-19"))).toBe("2026-11");
    expect(getPreviousYearMonthCode(Temporal.PlainDate.from("2026-01-05"))).toBe("2025-12");
  });

  it("resolves explicit or omitted target month and rejects future months", () => {
    const today = Temporal.PlainDate.from("2026-12-19");
    expect(resolveConsolidationYearMonth(undefined, today)).toBe("2026-11");
    expect(resolveConsolidationYearMonth("2026-10", today)).toBe("2026-10");
    expect(resolveConsolidationYearMonth("2026-12", today)).toBe("2026-12");
    expect(() => resolveConsolidationYearMonth("2027-01", today)).toThrow(
      InvalidYearMonthCodeError,
    );
    expect(() => resolveConsolidationYearMonth("november", today)).toThrow(
      InvalidYearMonthCodeError,
    );
  });
});
