import { isYearMonthCode, type YearMonthCode } from "@app/bank-statement/year-month-code";
import type { StatementPeriodEntry } from "@app/bank-statement/types";

export interface MonthOption {
  year: number;
  month: number;
  yearMonth: YearMonthCode;
  label: string;
}

export interface YearGroup {
  year: number;
  months: MonthOption[];
}

export type ParsedRoute =
  | { kind: "root" }
  | { kind: "statement"; yearMonth: YearMonthCode }
  | { kind: "invalid"; raw: string };

export type NavigationResolution =
  | { kind: "statement"; yearMonth: YearMonthCode; shouldReplaceUrl: boolean }
  | { kind: "empty" }
  | { kind: "invalid"; raw: string };

const MONTH_FORMATTER = new Intl.DateTimeFormat("en-GB", {
  month: "long",
  timeZone: "UTC",
});

export function toYearMonthCodeFromEntry(entry: StatementPeriodEntry): YearMonthCode {
  const paddedMonth = String(entry.month).padStart(2, "0");
  return `${entry.year}-${paddedMonth}` as YearMonthCode;
}

export function buildStatementPath(yearMonth: YearMonthCode): string {
  return `/statements/${yearMonth}`;
}

export function formatMonthLabel(month: number): string {
  return MONTH_FORMATTER.format(new Date(Date.UTC(2026, month - 1, 1)));
}

export function parseStatementPathname(pathname: string): ParsedRoute {
  const segments = pathname.split("/").filter(Boolean);
  if (segments.length === 0) {
    return { kind: "root" };
  }

  if (segments.length === 1) {
    const [only] = segments;
    if (only === "statements") {
      return { kind: "root" };
    }
    if (isYearMonthCode(only)) {
      return { kind: "statement", yearMonth: only };
    }
    return { kind: "invalid", raw: only };
  }

  if (segments.length === 2 && segments[0] === "statements") {
    const candidate = segments[1];
    if (isYearMonthCode(candidate)) {
      return { kind: "statement", yearMonth: candidate };
    }
    return { kind: "invalid", raw: candidate };
  }

  return { kind: "invalid", raw: segments.join("/") };
}

export function groupStatementsByYear(entries: readonly StatementPeriodEntry[]): YearGroup[] {
  const groupsByYear = new Map<number, Map<number, MonthOption>>();

  for (const entry of entries) {
    let months = groupsByYear.get(entry.year);
    if (!months) {
      months = new Map<number, MonthOption>();
      groupsByYear.set(entry.year, months);
    }
    if (!months.has(entry.month)) {
      months.set(entry.month, {
        year: entry.year,
        month: entry.month,
        yearMonth: toYearMonthCodeFromEntry(entry),
        label: formatMonthLabel(entry.month),
      });
    }
  }

  return [...groupsByYear.entries()]
    .toSorted(([yearA], [yearB]) => yearB - yearA)
    .map(([year, months]) => ({
      year,
      months: [...months.values()].toSorted((a, b) => b.month - a.month),
    }));
}

export function resolveNavigationTarget(
  route: ParsedRoute,
  availableStatements: readonly StatementPeriodEntry[],
): NavigationResolution {
  if (route.kind === "invalid") {
    return route;
  }
  if (route.kind === "statement") {
    return {
      kind: "statement",
      yearMonth: route.yearMonth,
      shouldReplaceUrl: false,
    };
  }
  const latest = availableStatements[0];
  if (!latest) {
    return { kind: "empty" };
  }
  return {
    kind: "statement",
    yearMonth: toYearMonthCodeFromEntry(latest),
    shouldReplaceUrl: true,
  };
}

export function resolveYearSelection(
  groups: readonly YearGroup[],
  selectedYear: number,
): YearMonthCode | null {
  const group = groups.find((candidate) => candidate.year === selectedYear);
  const latestMonth = group?.months[0];
  return latestMonth ? latestMonth.yearMonth : null;
}
