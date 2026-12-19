import { describe, expect, it } from "vitest";
import type { StatementPeriodEntry } from "@app/bank-statement/types";
import {
  buildStatementPath,
  formatMonthLabel,
  groupStatementsByYear,
  parseStatementPathname,
  resolveNavigationTarget,
  resolveYearSelection,
  toYearMonthCodeFromEntry,
} from "./navigation.ts";

describe("navigation helpers", () => {
  it("converts StatementPeriodEntry into zero-padded YearMonthCode", () => {
    expect(toYearMonthCodeFromEntry({ year: 2026, month: 2 })).toBe("2026-02");
    expect(toYearMonthCodeFromEntry({ year: 2025, month: 12 })).toBe("2025-12");
  });

  it("parses root, canonical statement, legacy statement, and invalid pathnames", () => {
    expect(parseStatementPathname("/")).toEqual({ kind: "root" });
    expect(parseStatementPathname("/statements")).toEqual({ kind: "root" });
    expect(parseStatementPathname("/statements/")).toEqual({ kind: "root" });
    expect(parseStatementPathname("/statements/2026-02")).toEqual({
      kind: "statement",
      yearMonth: "2026-02",
    });
    expect(parseStatementPathname("/statements/2026-02/")).toEqual({
      kind: "statement",
      yearMonth: "2026-02",
    });
    expect(parseStatementPathname("/2026-01")).toEqual({
      kind: "statement",
      yearMonth: "2026-01",
    });
    expect(parseStatementPathname("/statements/2026-13")).toEqual({
      kind: "invalid",
      raw: "2026-13",
    });
    expect(parseStatementPathname("/statements/november")).toEqual({
      kind: "invalid",
      raw: "november",
    });
    expect(parseStatementPathname("/unknown/path")).toEqual({
      kind: "invalid",
      raw: "unknown/path",
    });
  });

  it("builds canonical statement URLs and localized month names", () => {
    expect(buildStatementPath("2026-02")).toBe("/statements/2026-02");
    expect(formatMonthLabel(1)).toBe("January");
    expect(formatMonthLabel(2)).toBe("February");
    expect(formatMonthLabel(12)).toBe("December");
  });

  it("groups statements by descending year and descending month without empty years", () => {
    const entries: StatementPeriodEntry[] = [
      { year: 2025, month: 11 },
      { year: 2026, month: 1 },
      { year: 2026, month: 3 },
      { year: 2026, month: 3 },
      { year: 2025, month: 12 },
    ];

    expect(groupStatementsByYear(entries)).toEqual([
      {
        year: 2026,
        months: [
          { year: 2026, month: 3, yearMonth: "2026-03", label: "March" },
          { year: 2026, month: 1, yearMonth: "2026-01", label: "January" },
        ],
      },
      {
        year: 2025,
        months: [
          { year: 2025, month: 12, yearMonth: "2025-12", label: "December" },
          { year: 2025, month: 11, yearMonth: "2025-11", label: "November" },
        ],
      },
    ]);

    expect(groupStatementsByYear([])).toEqual([]);
  });

  it("resolves navigation targets and year switches cleanly", () => {
    const entries: StatementPeriodEntry[] = [
      { year: 2026, month: 2 },
      { year: 2026, month: 1 },
      { year: 2025, month: 12 },
      { year: 2025, month: 11 },
    ];
    const groups = groupStatementsByYear(entries);

    expect(resolveNavigationTarget({ kind: "root" }, entries)).toEqual({
      kind: "statement",
      yearMonth: "2026-02",
      shouldReplaceUrl: true,
    });
    expect(resolveNavigationTarget({ kind: "root" }, [])).toEqual({ kind: "empty" });
    expect(resolveNavigationTarget({ kind: "statement", yearMonth: "2025-12" }, [])).toEqual({
      kind: "statement",
      yearMonth: "2025-12",
      shouldReplaceUrl: false,
    });
    expect(resolveNavigationTarget({ kind: "invalid", raw: "2026-13" }, entries)).toEqual({
      kind: "invalid",
      raw: "2026-13",
    });

    expect(resolveYearSelection(groups, 2025)).toBe("2025-12");
    expect(resolveYearSelection(groups, 2026)).toBe("2026-02");
    expect(resolveYearSelection(groups, 2024)).toBeNull();
  });
});
