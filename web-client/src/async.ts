import { fetchWithRetry, toJson, type RetryOptions } from "@app/lib/fetch";
import type { YearMonthCode } from "@app/bank-statement/year-month-code";
import type { Statement, StatementPeriodEntry } from "@app/bank-statement/types";

export interface StatementFetchOptions {
  signal?: AbortSignal;
  baseUrl?: string;
  retryOptions?: RetryOptions;
}

interface StatementListResponse {
  data: StatementPeriodEntry[];
}

function buildApiUrl(path: string, baseUrl?: string): string {
  if (!baseUrl) return path;
  return `${baseUrl.replace(/\/+$/, "")}${path}`;
}

export function listMonthlyStatements(
  options?: StatementFetchOptions,
): Promise<StatementPeriodEntry[]> {
  const url = buildApiUrl("/api/statements", options?.baseUrl);
  return fetchWithRetry(url, { signal: options?.signal }, options?.retryOptions)
    .then(toJson<StatementListResponse>)
    .then((payload) => payload.data);
}

export function getMonthlyStatement(
  yearMonthCode: YearMonthCode,
  options?: StatementFetchOptions,
): Promise<Statement> {
  const url = buildApiUrl(`/api/statements/${yearMonthCode}.json`, options?.baseUrl);
  return fetchWithRetry(url, { signal: options?.signal }, options?.retryOptions).then(
    toJson<Statement>,
  );
}
