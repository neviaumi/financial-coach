import { Temporal } from "@js-temporal/polyfill";
import type { StorageClient, StorageFileItem } from "@app/lib/storage";
import { dateFromYearMonthCode, type YearMonthCode } from "@app/bank-statement/year-month-code";

const DATE_PATTERN =
  /(?:^|[^0-9])(20\d{2})-(0[1-9]|1[0-2])(?:-(0[1-9]|[12]\d|3[01]))?(?=$|[^0-9])/g;

function extractFileName(filePath: string): string {
  const segments = filePath.split("/");
  return segments[segments.length - 1] ?? filePath;
}

function getCandidateYearMonths(yearMonth: YearMonthCode): Set<string> {
  const targetStart = dateFromYearMonthCode(yearMonth);
  const next = targetStart.add({ months: 1 });
  const format = (date: Temporal.PlainDate) =>
    `${date.year}-${String(date.month).padStart(2, "0")}`;
  return new Set([format(targetStart), format(next)]);
}

export function isCandidateStatementPath(
  filePath: string,
  yearMonth: YearMonthCode,
  statementsPrefix: string,
): boolean {
  const normalizedPrefix = statementsPrefix.replace(/^\/+|\/+$/g, "");
  const consolidatedPrefix = `${normalizedPrefix}/Consolidated/`;
  if (filePath.startsWith(consolidatedPrefix)) {
    return false;
  }
  if (!filePath.toLowerCase().endsWith(".pdf")) {
    return false;
  }

  const fileName = extractFileName(filePath);
  const matches = [...fileName.matchAll(DATE_PATTERN)];
  if (matches.length === 0) {
    return true;
  }

  const allowedMonths = getCandidateYearMonths(yearMonth);
  return matches.some((match) => allowedMonths.has(`${match[1]}-${match[2]}`));
}

export async function discoverCandidateStatements(
  storage: StorageClient,
  yearMonth: YearMonthCode,
): Promise<StorageFileItem[]> {
  const searchPrefix = `${storage.statementsPrefix}/`;
  const searchResult = await storage.searchFiles(searchPrefix, true);
  return searchResult.files
    .filter((file) => isCandidateStatementPath(file.path, yearMonth, storage.statementsPrefix))
    .toSorted((a, b) => a.path.localeCompare(b.path));
}
