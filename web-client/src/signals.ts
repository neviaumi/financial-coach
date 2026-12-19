import { signal } from "@lit-labs/signals";
import type { Statement, StatementPeriodEntry } from "@app/bank-statement/types";
import type { YearMonthCode } from "@app/bank-statement/year-month-code";

export const statement = signal<Statement | null>(null);
export const availableStatements = signal<StatementPeriodEntry[]>([]);
export const activeYearMonth = signal<YearMonthCode | null>(null);
