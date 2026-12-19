import { Temporal } from "@js-temporal/polyfill";

type MonthCode = "01" | "02" | "03" | "04" | "05" | "06" | "07" | "08" | "09" | "10" | "11" | "12";
export type YearMonthCode = `${number}-${MonthCode}`;

export function isYearMonthCode(value: string): value is YearMonthCode {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

export class InvalidYearMonthCodeError extends Error {
  constructor(value: string, message?: string) {
    super(message ?? `Invalid yearMonth: ${value}. Expected format YYYY-MM, for example: 2026-10.`);
    this.name = "InvalidYearMonthCodeError";
  }
}

export function toYearMonthCode(date: Temporal.PlainDate | string | undefined): YearMonthCode {
  if (!date) throw new InvalidYearMonthCodeError("", "yearMonthCode is empty");
  const yearMonthCode: string =
    typeof date === "string" ? date : `${date.year}-${String(date.month).padStart(2, "0")}`;
  if (isYearMonthCode(yearMonthCode)) {
    return yearMonthCode;
  }
  throw new InvalidYearMonthCodeError(yearMonthCode);
}

export function dateFromYearMonthCode(yearMonthCode: string): Temporal.PlainDate {
  if (yearMonthCode === "now") {
    return Temporal.Now.plainDateISO().with({ day: 1 });
  }
  if (!isYearMonthCode(yearMonthCode)) {
    throw new InvalidYearMonthCodeError(yearMonthCode);
  }
  const [year, month] = yearMonthCode.split("-");
  return new Temporal.PlainDate(parseInt(year, 10), parseInt(month, 10), 1);
}

export function getPreviousYearMonthCode(
  today: Temporal.PlainDate = Temporal.Now.plainDateISO(),
): YearMonthCode {
  const previousMonthDate = today.with({ day: 1 }).subtract({ months: 1 });
  return toYearMonthCode(previousMonthDate);
}

export function resolveConsolidationYearMonth(
  input: string | null | undefined,
  today: Temporal.PlainDate = Temporal.Now.plainDateISO(),
): YearMonthCode {
  if (input === undefined || input === null || input === "") {
    return getPreviousYearMonthCode(today);
  }
  if (typeof input !== "string" || !isYearMonthCode(input)) {
    throw new InvalidYearMonthCodeError(String(input));
  }
  const targetStart = dateFromYearMonthCode(input);
  const currentMonthStart = today.with({ day: 1 });
  if (Temporal.PlainDate.compare(targetStart, currentMonthStart) > 0) {
    throw new InvalidYearMonthCodeError(
      input,
      `Unsupported future yearMonth: ${input}. Must not be later than ${toYearMonthCode(currentMonthStart)}.`,
    );
  }
  return input;
}
