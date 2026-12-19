import type { Context } from "hono";
import { factory } from "../app-factory.ts";
import {
  getMonthlyStatement,
  getMonthlyStatementPdf,
  listAvailableMonthlyStatements,
} from "@app/bank-statement";
import { InvalidYearMonthCodeError, toYearMonthCode } from "@app/bank-statement/year-month-code";
import type { Transaction } from "@app/bank-statement/types";
import { NetworkError } from "@app/lib/fetch";
import { StorageNotFoundError, type StorageClient } from "@app/lib/storage";

function extractYearMonthCodeFromPathParams(param: string | undefined) {
  if (!param) {
    throw new InvalidYearMonthCodeError("", "Missing yearMonthCode parameter");
  }
  return toYearMonthCode(param.split(".")[0]);
}

function escapeCsvField(val: unknown): string {
  if (val === undefined || val === null) return "";
  const str = String(val);
  if (str.includes(",") || str.includes('"') || str.includes("\n") || str.includes("\r")) {
    return `"${str.replaceAll('"', '""')}"`;
  }
  return str;
}

function transactionsToCsv(transactions: Transaction[]): string {
  const headers = [
    "from.Bank",
    "from.AccountNumber",
    "from.AccountType",
    "source",
    "merchantCategoryCode",
    "to",
    "additionalInformation",
    "proprietaryBankTransactionCode",
    "bookingDate",
    "transaction.amount",
    "transaction.currency",
    "transaction.id",
  ];
  const rows = transactions.map((t) => [
    t.institution?.bankName ?? "",
    t.institution?.accountNumber ?? "",
    t.institution?.accountType ?? "",
    t.source ?? "",
    t.merchantCategoryCode ?? "",
    t.to ?? "",
    t.remittanceInformationUnstructured ?? "",
    "",
    t.bookingDate ?? "",
    t.transactionAmount?.amount ?? "",
    t.transactionAmount?.currency ?? "",
    t.internalTransactionId ?? "",
  ]);
  const bom = "\uFEFF";
  const headerLine = headers.map(escapeCsvField).join(",");
  const rowLines = rows.map((row) => row.map(escapeCsvField).join(",")).join("\n");
  return `${bom}${headerLine}\n${rowLines}\n`;
}

function handleStatementError(c: Context, yearMonthCode: string, error: unknown) {
  if (error instanceof InvalidYearMonthCodeError) {
    return c.json({ error: error.message }, 400);
  }
  if (error instanceof StorageNotFoundError) {
    return c.json({ error: `Statement ${yearMonthCode} not found in storage.` }, 404);
  }
  if (error instanceof NetworkError) {
    console.error(`Network error fetching statement for ${yearMonthCode}:`, error);
    return c.json({ error: error.message }, 502);
  }
  console.error(`Error fetching statement for ${yearMonthCode}:`, error);
  return c.json({ error: "Statement could not be loaded." }, 502);
}

export function createStatementsApp(storage?: StorageClient) {
  const app = factory.createApp();

  app
    .get("/", async (c: Context) => {
      try {
        const data = await listAvailableMonthlyStatements(storage);
        return c.json({ data });
      } catch (error) {
        if (error instanceof NetworkError) {
          console.error("Network error listing consolidated statements:", error);
          return c.json({ error: error.message }, 502);
        }
        console.error("Error listing consolidated statements:", error);
        return c.json({ error: "Statements could not be listed." }, 502);
      }
    })
    .get("/:yearMonthCode{.+\\.json}", async (c: Context) => {
      let yearMonthCode = "";
      try {
        const resolved = extractYearMonthCodeFromPathParams(c.req.param("yearMonthCode"));
        yearMonthCode = resolved;
        const content = await getMonthlyStatement(resolved, storage);
        return c.json(content);
      } catch (error) {
        return handleStatementError(c, yearMonthCode, error);
      }
    })
    .get("/:yearMonthCode{.+\\.csv}", async (c: Context) => {
      let yearMonthCode = "";
      try {
        const resolved = extractYearMonthCodeFromPathParams(c.req.param("yearMonthCode"));
        yearMonthCode = resolved;
        const statement = await getMonthlyStatement(resolved, storage);
        const responseBody = transactionsToCsv(statement.transactions);
        return c.body(responseBody, 200, {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="${resolved}.csv"`,
        });
      } catch (error) {
        return handleStatementError(c, yearMonthCode, error);
      }
    })
    .get("/:yearMonthCode{.+\\.pdf}", async (c: Context) => {
      let yearMonthCode = "";
      try {
        const resolved = extractYearMonthCodeFromPathParams(c.req.param("yearMonthCode"));
        yearMonthCode = resolved;
        const pdfBytes = await getMonthlyStatementPdf(resolved, storage);
        return c.body(new Uint8Array(pdfBytes), 200, {
          "Content-Type": "application/pdf",
          "Content-Disposition": `inline; filename="${resolved}.pdf"`,
        });
      } catch (error) {
        return handleStatementError(c, yearMonthCode, error);
      }
    })
    .get("/:yearMonthCode{.+\\.html}", (c: Context) => {
      return c.text("Not Implemented", 501);
    });

  return app;
}

export default createStatementsApp();
