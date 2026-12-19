import {
  createStorageClientFromEnv,
  type StorageClient,
  type StorageFileItem,
} from "@app/lib/storage";
import type { Statement, StatementPeriodEntry, Transaction } from "./types.ts";
import type { YearMonthCode } from "./year-month-code.ts";

type BaseStatement = Omit<Statement, "period" | "balance">;

function resolveStorageClient(storage?: StorageClient): StorageClient {
  return storage ?? createStorageClientFromEnv();
}

export function withPeriod(
  statement: BaseStatement,
  period: Statement["period"],
): BaseStatement & { period: Statement["period"] } {
  return Object.assign(statement, {
    period,
  });
}

export function withBalance(
  statement: BaseStatement,
  balance: Statement["balance"],
): BaseStatement & { balance: Statement["balance"] } {
  return Object.assign(statement, {
    balance,
  });
}

export function asStatement(statement: BaseStatement): Statement {
  return statement as Statement;
}

export function fromTransactions(
  transactions: Transaction[],
): Omit<Statement, "period" | "balance"> {
  const transactionsSorted = transactions
    .map((transaction) => {
      const to = transaction.remittanceInformationUnstructured
        ? transaction.remittanceInformationUnstructured
        : transaction.creditorName;
      return Object.assign(transaction, {
        to: to!,
      });
    })
    .toSorted(
      (a, b) =>
        new Date(a.valueDateTime ?? a.bookingDateTime).getTime() -
        new Date(b.valueDateTime ?? b.bookingDateTime).getTime(),
    );
  return {
    transactions: transactionsSorted,
  };
}

export async function saveTransactionsAsMonthlyStatement(
  yearMonthCode: YearMonthCode,
  statement: Statement,
  storage?: StorageClient,
): Promise<void> {
  const client = resolveStorageClient(storage);
  const path = client.resolveStatementPath(`Consolidated/${yearMonthCode}.json`);
  await client.putFile(path, JSON.stringify(statement, null, 2), "application/json");
}

export async function getMonthlyStatement(
  yearMonthCode: YearMonthCode,
  storage?: StorageClient,
): Promise<Statement> {
  const client = resolveStorageClient(storage);
  const path = client.resolveStatementPath(`Consolidated/${yearMonthCode}.json`);
  return client.getJson<Statement>(path);
}

export async function saveMonthlyStatementPdf(
  yearMonthCode: YearMonthCode,
  pdfBytes: Buffer | Uint8Array,
  storage?: StorageClient,
): Promise<void> {
  const client = resolveStorageClient(storage);
  const path = client.resolveStatementPath(`Consolidated/${yearMonthCode}.pdf`);
  await client.putFile(path, pdfBytes, "application/pdf");
}

export async function getMonthlyStatementPdf(
  yearMonthCode: YearMonthCode,
  storage?: StorageClient,
): Promise<Buffer> {
  const client = resolveStorageClient(storage);
  const path = client.resolveStatementPath(`Consolidated/${yearMonthCode}.pdf`);
  return client.getFile(path);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function parseConsolidatedStatementPeriods(
  files: readonly StorageFileItem[],
  statementsPrefix: string,
): StatementPeriodEntry[] {
  const normalizedPrefix = statementsPrefix.replace(/^\/+|\/+$/g, "");
  const consolidatedPattern = new RegExp(
    `^${escapeRegExp(normalizedPrefix)}/Consolidated/(\\d{4})-(0[1-9]|1[0-2])\\.json$`,
  );
  const seen = new Map<string, StatementPeriodEntry>();

  for (const file of files) {
    const match = consolidatedPattern.exec(file.path);
    if (!match) continue;
    const year = Number.parseInt(match[1], 10);
    const month = Number.parseInt(match[2], 10);
    const key = `${year}-${match[2]}`;
    if (!seen.has(key)) {
      seen.set(key, { year, month });
    }
  }

  return [...seen.values()].toSorted((a, b) => b.year - a.year || b.month - a.month);
}

export async function listAvailableMonthlyStatements(
  storage?: StorageClient,
): Promise<StatementPeriodEntry[]> {
  const client = resolveStorageClient(storage);
  const prefix = client.resolveStatementPath("Consolidated/");
  const result = await client.searchFiles(prefix, false);
  return parseConsolidatedStatementPeriods(result.files, client.statementsPrefix);
}
