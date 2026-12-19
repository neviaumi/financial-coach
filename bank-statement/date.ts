import { Temporal } from "@js-temporal/polyfill";
import { dateFromYearMonthCode, type YearMonthCode } from "./year-month-code.ts";

export function getStableStatementStartDate(date: Temporal.PlainDate): Temporal.PlainDate {
  const today = Temporal.Now.plainDateISO();
  if (today.since(date.with({ day: date.daysInMonth })).total("day") < 15) {
    return today.subtract({ months: 1 }).with({ day: 1 });
  }
  return date.with({ day: 1 });
}

export function getStatementMonthRange(startDate: Temporal.PlainDate): {
  startDate: Temporal.PlainDate;
  endDate: Temporal.PlainDate;
} {
  return { startDate, endDate: startDate.with({ day: startDate.daysInMonth }) };
}

export function getCalendarMonthPeriod(yearMonthCode: YearMonthCode): {
  start: string;
  end: string;
} {
  const startDate = dateFromYearMonthCode(yearMonthCode);
  const { endDate } = getStatementMonthRange(startDate);
  return {
    start: startDate.toString(),
    end: endDate.toString(),
  };
}
