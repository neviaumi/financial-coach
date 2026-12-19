import { http, HttpResponse } from "msw/http";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { StorageClient } from "@app/lib/storage";
import type { Statement } from "@app/bank-statement/types";
import {
  buildConsolidatedStatement,
  consolidateMonth,
  NoStatementsFoundError,
} from "./consolidator.ts";

const STORAGE_BASE_URL = "https://storage.home.handy-david.dev";
const STATEMENTS_PREFIX = "expense/Statements";

const server = setupServer();

beforeAll(() => {
  server.listen({ onUnhandledFrame: "error" });
});

afterEach(() => {
  server.resetHandlers();
});

afterAll(() => {
  server.close();
});

function createStorageClient(): StorageClient {
  return new StorageClient({
    baseUrl: STORAGE_BASE_URL,
    statementsPrefix: STATEMENTS_PREFIX,
    retryOptions: { baseDelayMs: 1, maxWaitMs: 2 },
  });
}

describe("buildConsolidatedStatement", () => {
  it("filters strictly to calendar month, deduplicates, assigns deterministic IDs, and sums cash-on-hand excluding Credit", () => {
    const statement = buildConsolidatedStatement({
      yearMonth: "2026-10",
      extractedDocuments: [
        {
          source: "AMEX/2026-11-07.pdf",
          closingBalance: {
            referenceDate: "2026-11-07",
            amount: "-950.00",
            currency: "GBP",
            accountType: "Credit",
          },
          transactions: [
            {
              bookingDate: "2026-09-30",
              transactionAmount: { amount: "-5.00", currency: "GBP" },
              creditorName: "Out of range Sep",
              remittanceInformationUnstructured: "Out of range Sep",
              institution: {
                bankName: "AMEX",
                accountNumber: "11008",
                accountType: "Credit",
              },
            },
            {
              bookingDate: "2026-10-15",
              transactionAmount: { amount: "-20.00", currency: "GBP" },
              creditorName: "Sainsburys",
              remittanceInformationUnstructured: "Sainsburys London",
              institution: {
                bankName: "AMEX",
                accountNumber: "11008",
                accountType: "Credit",
              },
            },
            {
              bookingDate: "2026-10-15",
              transactionAmount: { amount: "-20.00", currency: "GBP" },
              creditorName: "Sainsburys",
              remittanceInformationUnstructured: "Sainsburys London",
              institution: {
                bankName: "AMEX",
                accountNumber: "11008",
                accountType: "Credit",
              },
            },
            {
              bookingDate: "2026-11-01",
              transactionAmount: { amount: "-9.99", currency: "GBP" },
              creditorName: "Out of range Nov",
              remittanceInformationUnstructured: "Out of range Nov",
              institution: {
                bankName: "AMEX",
                accountNumber: "11008",
                accountType: "Credit",
              },
            },
          ],
        },
        {
          source: "Chase/2026-10-31.pdf",
          closingBalance: {
            referenceDate: "2026-10-31",
            amount: "2000.50",
            currency: "GBP",
            accountType: "Current",
          },
          transactions: [
            {
              bookingDate: "2026-10-01",
              transactionAmount: { amount: "3000.00", currency: "GBP" },
              creditorName: "Employer Payroll",
              remittanceInformationUnstructured: "Monthly Salary",
              institution: {
                bankName: "Chase",
                accountNumber: "35256112",
                accountType: "Current",
              },
            },
          ],
        },
        {
          source: "Barclays/2026-10-25.pdf",
          closingBalance: {
            referenceDate: "2026-10-25",
            amount: "500.25",
            currency: "GBP",
            accountType: "Saving",
          },
          transactions: [],
        },
      ],
    });

    expect(statement.period).toEqual({ start: "2026-10-01", end: "2026-10-31" });
    expect(statement.balance).toEqual({
      referenceDate: "2026-10-31",
      amount: { amount: "2500.75", currency: "GBP" },
    });
    expect(statement.transactions).toHaveLength(2);
    expect(statement.transactions[0].internalTransactionId).toBe("txn_2026_10_001");
    expect(statement.transactions[0].to).toBe("Monthly Salary");
    expect(statement.transactions[1].internalTransactionId).toBe("txn_2026_10_002");
    expect(statement.transactions[1].to).toBe("Sainsburys London");
  });

  it("deduplicates consecutive monthly statements for the same cash account and ignores balances past period.end + 15 days", () => {
    const statement = buildConsolidatedStatement({
      yearMonth: "2026-10",
      extractedDocuments: [
        {
          source: "Barclays/Barclays_2026-10-09_Current_1052_Statement.pdf",
          closingBalance: {
            bankName: "Barclays",
            accountNumber: "53631052",
            referenceDate: "2026-10-09",
            amount: "1200.00",
            currency: "GBP",
            accountType: "Current",
          },
          transactions: [],
        },
        {
          source: "Barclays/Barclays_2026-11-10_Current_1052_Statement.pdf",
          closingBalance: {
            bankName: "Barclays",
            accountNumber: "53631052",
            referenceDate: "2026-11-10",
            amount: "1800.00",
            currency: "GBP",
            accountType: "Current",
          },
          transactions: [],
        },
        {
          source: "Chase/CHASE_2026-10-31_CURRENT_5757_Statement.pdf",
          closingBalance: {
            bankName: "Chase",
            accountNumber: "62605757",
            referenceDate: "2026-10-31",
            amount: "300.00",
            currency: "GBP",
            accountType: "Current",
          },
          transactions: [],
        },
        {
          source: "Chase/CHASE_2026-11-30_CURRENT_5757_Statement.pdf",
          closingBalance: {
            bankName: "Chase",
            accountNumber: "62605757",
            referenceDate: "2026-11-30",
            amount: "9999.00",
            currency: "GBP",
            accountType: "Current",
          },
          transactions: [],
        },
      ],
    });

    expect(statement.balance).toEqual({
      referenceDate: "2026-11-10",
      amount: { amount: "2100.00", currency: "GBP" },
    });
  });
});

describe("consolidateMonth HTTP interactions (MSW)", () => {
  it("uploads classified consolidated JSON and printable PDF to shared storage", async () => {
    const uploads = new Map<string, { contentType: string; body: Buffer }>();
    const rawPdfPath = "expense/Statements/Chase/Chase_2026-10_Current.pdf";

    server.use(
      http.get(`${STORAGE_BASE_URL}/search`, () =>
        HttpResponse.json({
          prefixes: [],
          files: [
            {
              path: rawPdfPath,
              blob_url: `${STORAGE_BASE_URL}/${rawPdfPath}`,
              size: 15,
              content_type: "application/pdf",
            },
          ],
        }),
      ),
      http.get(`${STORAGE_BASE_URL}/${rawPdfPath}`, () =>
        HttpResponse.arrayBuffer(Buffer.from("%PDF-1.4 sample").buffer, {
          headers: { "Content-Type": "application/pdf" },
        }),
      ),
      http.get(`${STORAGE_BASE_URL}/expense/Statements/Consolidated/2026-09.json`, () =>
        HttpResponse.json({ detail: "Not found" }, { status: 404 }),
      ),
      http.put(
        `${STORAGE_BASE_URL}/expense/Statements/Consolidated/:filename`,
        async ({ params, request }) => {
          const key = `expense/Statements/Consolidated/${String(params.filename)}`;
          const bytes = Buffer.from(await request.arrayBuffer());
          uploads.set(key, {
            contentType: request.headers.get("content-type") ?? "",
            body: bytes,
          });
          return HttpResponse.json({ path: key, size: bytes.length }, { status: 201 });
        },
      ),
    );

    const result = await consolidateMonth(
      { yearMonth: "2026-10", period: { start: "2026-10-01", end: "2026-10-31" } },
      {
        storage: createStorageClient(),
        extractText: async () => "Lidl GB -12.34",
        extractStatement: async () => ({
          transactions: [
            {
              bookingDate: "2026-10-12",
              transactionAmount: { amount: "-12.34", currency: "GBP" },
              creditorName: "Lidl",
              remittanceInformationUnstructured: "Lidl GB",
              institution: {
                bankName: "Chase",
                accountNumber: "35256112",
                accountType: "Current",
              },
            },
          ],
          closingBalance: {
            referenceDate: "2026-10-31",
            amount: "1500.00",
            currency: "GBP",
            accountType: "Current",
          },
        }),
        classifyStatement: async () => ({
          mccByTransactionId: { txn_2026_10_001: "5411" },
          aiReview: {
            insightSummary: { plain: "Clean month", html: "<p>Clean month</p>" },
            analysisRationale: [],
            actionPlan: [],
          },
        }),
        renderPdf: async () => Buffer.from("%PDF-1.4 summary"),
      },
    );

    expect(result.transactions[0].merchantCategoryCode).toBe("5411");
    expect(result.aiReview?.insightSummary.plain).toBe("Clean month");

    const jsonUpload = uploads.get("expense/Statements/Consolidated/2026-10.json");
    expect(jsonUpload?.contentType).toBe("application/json");
    const uploadedStatement = JSON.parse(jsonUpload!.body.toString("utf8")) as Statement;
    expect(uploadedStatement.balance.amount.amount).toBe("1500.00");
    expect(uploadedStatement.transactions[0].merchantCategoryCode).toBe("5411");

    const pdfUpload = uploads.get("expense/Statements/Consolidated/2026-10.pdf");
    expect(pdfUpload?.contentType).toBe("application/pdf");
    expect(pdfUpload?.body.toString("utf8")).toBe("%PDF-1.4 summary");
  });

  it("throws NoStatementsFoundError and sends zero PUT uploads so existing consolidated JSON stays intact", async () => {
    let putCount = 0;

    server.use(
      http.get(`${STORAGE_BASE_URL}/search`, () =>
        HttpResponse.json({
          prefixes: [],
          files: [
            {
              path: "expense/Statements/Consolidated/2026-10.json",
              blob_url: `${STORAGE_BASE_URL}/expense/Statements/Consolidated/2026-10.json`,
              size: 100,
              content_type: "application/json",
            },
          ],
        }),
      ),
      http.put(`${STORAGE_BASE_URL}/*`, () => {
        putCount += 1;
        return HttpResponse.json({ path: "unexpected", size: 0 }, { status: 201 });
      }),
    );

    await expect(
      consolidateMonth(
        { yearMonth: "2026-10", period: { start: "2026-10-01", end: "2026-10-31" } },
        {
          storage: createStorageClient(),
          extractText: async () => "",
          extractStatement: async () => ({ transactions: [], closingBalance: null }),
          classifyStatement: async ({ statement }) => ({
            mccByTransactionId: {},
            aiReview: statement.aiReview,
          }),
          renderPdf: async () => Buffer.from("%PDF"),
        },
      ),
    ).rejects.toThrow(NoStatementsFoundError);

    expect(putCount).toBe(0);
  });
});
