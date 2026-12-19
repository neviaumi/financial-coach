import { Temporal } from "@js-temporal/polyfill";
import {
  asStatement,
  fromTransactions,
  getMonthlyStatement,
  saveMonthlyStatementPdf,
  saveTransactionsAsMonthlyStatement,
  withBalance,
  withPeriod,
} from "@app/bank-statement";
import type { Statement, Transaction } from "@app/bank-statement/types";
import {
  getPreviousYearMonthCode,
  dateFromYearMonthCode,
  type YearMonthCode,
} from "@app/bank-statement/year-month-code";
import { StorageNotFoundError, type StorageClient } from "@app/lib/storage";
import type {
  ExtractedBalance,
  ExtractedTransactionDraft,
  StatementClassificationOutput,
  StatementExtractionOutput,
} from "./ai-client.ts";
import { discoverCandidateStatements } from "./statement-discovery.ts";

const CASH_ACCOUNT_TYPES = new Set(["current", "saving", "savings", "joint"]);

export interface ExtractedDocument {
  source: string;
  transactions: ExtractedTransactionDraft[];
  closingBalance: ExtractedBalance | null;
}

export interface ConsolidationTarget {
  yearMonth: YearMonthCode;
  period: {
    start: string;
    end: string;
  };
}

export interface ConsolidatorDependencies {
  storage: StorageClient;
  extractText: (pdfBytes: Buffer) => Promise<string>;
  extractStatement: (params: {
    yearMonth: YearMonthCode;
    period: { start: string; end: string };
    source: string;
    text: string;
  }) => Promise<StatementExtractionOutput>;
  classifyStatement: (params: {
    yearMonth: YearMonthCode;
    statement: Statement;
    priorStatement: Statement | null;
  }) => Promise<StatementClassificationOutput>;
  renderPdf: (yearMonth: YearMonthCode) => Promise<Buffer>;
}

export class NoStatementsFoundError extends Error {
  constructor(yearMonth: YearMonthCode) {
    super(`No raw bank statement PDFs found in shared storage for ${yearMonth}.`);
    this.name = "NoStatementsFoundError";
  }
}

function buildDeduplicationKey(transaction: Transaction): string {
  return [
    transaction.bookingDate,
    transaction.transactionAmount.amount,
    transaction.transactionAmount.currency,
    transaction.institution.bankName,
    transaction.institution.accountNumber,
    transaction.remittanceInformationUnstructured.trim().toLowerCase(),
  ].join("|");
}

function normalizeDateTime(date: string): string {
  return date.includes("T") ? date : `${date}T00:00:00Z`;
}

function formatDeterministicId(yearMonth: YearMonthCode, index: number): string {
  const [year, month] = yearMonth.split("-");
  return `txn_${year}_${month}_${String(index + 1).padStart(3, "0")}`;
}

function deriveAccountKey(doc: ExtractedDocument, normalizedType: string): string {
  const closing = doc.closingBalance;
  const fallbackInstitution = doc.transactions[0]?.institution;
  const bankName = (closing?.bankName ?? fallbackInstitution?.bankName ?? "").trim().toLowerCase();
  const accountNumber = (closing?.accountNumber ?? fallbackInstitution?.accountNumber ?? "")
    .trim()
    .toLowerCase();
  if (bankName || accountNumber) {
    return `${bankName}|${accountNumber}|${normalizedType}`;
  }
  const normalizedSource = doc.source
    .replace(/20\d{2}-\d{2}(?:-\d{2})?/g, "")
    .trim()
    .toLowerCase();
  return `${normalizedSource}|${normalizedType}`;
}

function computeCashOnHandBalance(
  documents: ExtractedDocument[],
  period: { start: string; end: string },
): Statement["balance"] {
  const maxReferenceDate = Temporal.PlainDate.from(period.end).add({ days: 15 }).toString();
  const latestByAccount = new Map<
    string,
    { referenceDate: string; amount: number; currency: string }
  >();

  for (const doc of documents) {
    const closing = doc.closingBalance;
    if (!closing) continue;
    const normalizedType = closing.accountType.trim().toLowerCase();
    if (!CASH_ACCOUNT_TYPES.has(normalizedType)) {
      continue;
    }
    if (closing.referenceDate < period.start || closing.referenceDate > maxReferenceDate) {
      continue;
    }
    const parsedAmount = Number.parseFloat(closing.amount);
    if (!Number.isFinite(parsedAmount)) continue;

    const accountKey = deriveAccountKey(doc, normalizedType);
    const existing = latestByAccount.get(accountKey);
    if (!existing || closing.referenceDate >= existing.referenceDate) {
      latestByAccount.set(accountKey, {
        referenceDate: closing.referenceDate,
        amount: parsedAmount,
        currency: closing.currency || "GBP",
      });
    }
  }

  let totalAmount = 0;
  let currency = "GBP";
  let latestReferenceDate = "";
  for (const entry of latestByAccount.values()) {
    totalAmount += entry.amount;
    currency = entry.currency;
    if (entry.referenceDate > latestReferenceDate) {
      latestReferenceDate = entry.referenceDate;
    }
  }

  return {
    referenceDate: latestReferenceDate || period.end,
    amount: {
      amount: totalAmount.toFixed(2),
      currency,
    },
  };
}

export function buildConsolidatedStatement(params: {
  yearMonth: YearMonthCode;
  period?: { start: string; end: string };
  extractedDocuments: ExtractedDocument[];
}): Statement {
  const targetStart = dateFromYearMonthCode(params.yearMonth);
  const period = params.period ?? {
    start: targetStart.toString(),
    end: targetStart.with({ day: targetStart.daysInMonth }).toString(),
  };

  const seenKeys = new Set<string>();
  const filteredTransactions: Transaction[] = [];

  for (const doc of params.extractedDocuments) {
    for (const draft of doc.transactions) {
      if (draft.bookingDate < period.start || draft.bookingDate > period.end) {
        continue;
      }
      const parsedAmount = Number.parseFloat(draft.transactionAmount.amount);
      if (!Number.isFinite(parsedAmount)) {
        continue;
      }

      const transaction: Transaction = {
        bookingDate: draft.bookingDate,
        bookingDateTime: normalizeDateTime(draft.bookingDate),
        valueDate: draft.valueDate,
        valueDateTime: draft.valueDate ? normalizeDateTime(draft.valueDate) : undefined,
        transactionAmount: {
          amount: parsedAmount.toFixed(2),
          currency: draft.transactionAmount.currency || "GBP",
        },
        creditorName: draft.creditorName,
        remittanceInformationUnstructured: draft.remittanceInformationUnstructured,
        internalTransactionId: "",
        institution: draft.institution,
        source: doc.source,
      };

      const dedupeKey = buildDeduplicationKey(transaction);
      if (seenKeys.has(dedupeKey)) {
        continue;
      }
      seenKeys.add(dedupeKey);
      filteredTransactions.push(transaction);
    }
  }

  const base = fromTransactions(filteredTransactions);
  base.transactions.forEach((transaction, index) => {
    transaction.internalTransactionId = formatDeterministicId(params.yearMonth, index);
  });

  const balance = computeCashOnHandBalance(params.extractedDocuments, period);
  return asStatement(withBalance(withPeriod(base, period), balance));
}

function stripStatementsPrefix(fullPath: string, statementsPrefix: string): string {
  const prefix = `${statementsPrefix.replace(/^\/+|\/+$/g, "")}/`;
  return fullPath.startsWith(prefix) ? fullPath.slice(prefix.length) : fullPath;
}

function applyClassification(
  statement: Statement,
  classification: StatementClassificationOutput,
): Statement {
  const classifiedTransactions = statement.transactions.map((txn) => {
    const mcc = classification.mccByTransactionId[txn.internalTransactionId];
    return mcc ? { ...txn, merchantCategoryCode: mcc } : txn;
  });

  return {
    ...statement,
    transactions: classifiedTransactions,
    aiReview: classification.aiReview ?? statement.aiReview,
  };
}

async function tryLoadPriorStatement(
  yearMonth: YearMonthCode,
  storage: StorageClient,
): Promise<Statement | null> {
  const previousMonth = getPreviousYearMonthCode(dateFromYearMonthCode(yearMonth));
  try {
    return await getMonthlyStatement(previousMonth, storage);
  } catch (error) {
    if (error instanceof StorageNotFoundError) {
      return null;
    }
    throw error;
  }
}

export async function consolidateMonth(
  target: ConsolidationTarget,
  deps: ConsolidatorDependencies,
): Promise<Statement> {
  const candidateFiles = await discoverCandidateStatements(deps.storage, target.yearMonth);
  console.log(
    `[consolidator:${target.yearMonth}] Discovered ${candidateFiles.length} candidate statement PDFs.`,
  );
  if (candidateFiles.length === 0) {
    throw new NoStatementsFoundError(target.yearMonth);
  }

  const extractedDocuments: ExtractedDocument[] = [];
  for (const [index, file] of candidateFiles.entries()) {
    const pdfBytes = await deps.storage.getFile(file.path);
    const text = await deps.extractText(pdfBytes);
    const source = stripStatementsPrefix(file.path, deps.storage.statementsPrefix);
    console.log(
      `[consolidator:${target.yearMonth}] Extracting (${index + 1}/${candidateFiles.length}): ${source}`,
    );
    const extracted = await deps.extractStatement({
      yearMonth: target.yearMonth,
      period: target.period,
      source,
      text,
    });
    console.log(
      `[consolidator:${target.yearMonth}] Extracted ${extracted.transactions.length} transactions from ${source}`,
    );
    extractedDocuments.push({
      source,
      transactions: extracted.transactions,
      closingBalance: extracted.closingBalance,
    });
  }

  const merged = buildConsolidatedStatement({
    yearMonth: target.yearMonth,
    period: target.period,
    extractedDocuments,
  });

  if (merged.transactions.length === 0) {
    throw new NoStatementsFoundError(target.yearMonth);
  }

  const priorStatement = await tryLoadPriorStatement(target.yearMonth, deps.storage);
  console.log(
    `[consolidator:${target.yearMonth}] Classifying ${merged.transactions.length} consolidated transactions...`,
  );
  const classification = await deps.classifyStatement({
    yearMonth: target.yearMonth,
    statement: merged,
    priorStatement,
  });
  console.log(`[consolidator:${target.yearMonth}] Classification completed.`);
  const finalStatement = applyClassification(merged, classification);

  await saveTransactionsAsMonthlyStatement(target.yearMonth, finalStatement, deps.storage);
  console.log(`[consolidator:${target.yearMonth}] Uploaded Consolidated/${target.yearMonth}.json`);
  const pdfBuffer = await deps.renderPdf(target.yearMonth);
  await saveMonthlyStatementPdf(target.yearMonth, pdfBuffer, deps.storage);
  console.log(
    `[consolidator:${target.yearMonth}] Rendered and uploaded Consolidated/${target.yearMonth}.pdf (${pdfBuffer.length} bytes)`,
  );

  return finalStatement;
}
