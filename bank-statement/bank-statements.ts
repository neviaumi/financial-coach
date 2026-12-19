import { createStorageClientFromEnv, type StorageClient } from "@app/lib/storage";
import type { Statement, Transaction } from "./types.ts";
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
