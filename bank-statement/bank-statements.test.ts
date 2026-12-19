import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { StorageClient, StorageNotFoundError } from "@app/lib/storage";
import {
  getMonthlyStatement,
  getMonthlyStatementPdf,
  saveMonthlyStatementPdf,
  saveTransactionsAsMonthlyStatement,
} from "./bank-statements.ts";
import type { Statement } from "./types.ts";

describe("bank-statements storage persistence", () => {
  let server: Server;
  let storage: StorageClient;
  let store: Map<string, { body: Buffer; contentType: string }>;

  beforeEach(async () => {
    store = new Map();
    server = createServer(async (req, res) => {
      const requestUrl = new URL(req.url ?? "/", "http://127.0.0.1");
      const key = requestUrl.pathname
        .slice(1)
        .split("/")
        .map((segment) => decodeURIComponent(segment))
        .join("/");

      if (req.method === "PUT") {
        const chunks: Buffer[] = [];
        for await (const chunk of req) {
          chunks.push(Buffer.from(chunk));
        }
        const body = Buffer.concat(chunks);
        store.set(key, {
          body,
          contentType: req.headers["content-type"] ?? "application/octet-stream",
        });
        res.writeHead(201, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ path: key, size: body.length }));
        return;
      }

      if (req.method === "GET") {
        const found = store.get(key);
        if (!found) {
          res.writeHead(404, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ detail: "Not found" }));
          return;
        }
        res.writeHead(200, { "Content-Type": found.contentType });
        res.end(found.body);
        return;
      }

      res.writeHead(405);
      res.end();
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address() as AddressInfo;
    storage = new StorageClient({
      baseUrl: `http://127.0.0.1:${address.port}`,
      statementsPrefix: "expense/Statements",
      retryOptions: { baseDelayMs: 1, maxWaitMs: 2 },
    });
  });

  afterEach(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("saves and retrieves consolidated JSON and PDF via shared storage", async () => {
    const sample: Statement = {
      period: { start: "2026-10-01", end: "2026-10-31" },
      balance: { referenceDate: "2026-10-31", amount: { amount: "1234.56", currency: "GBP" } },
      transactions: [
        {
          bookingDate: "2026-10-12",
          bookingDateTime: "2026-10-12T10:00:00Z",
          transactionAmount: { amount: "-25.00", currency: "GBP" },
          remittanceInformationUnstructured: "Sainsburys",
          to: "Sainsburys",
          merchantCategoryCode: "5411",
          internalTransactionId: "txn_2026_10_001",
          institution: {
            bankName: "AMEX",
            accountNumber: "xxxx-xxxxxx-11008",
            accountType: "Credit",
          },
          source: "AMEX/2026-11-07.pdf",
        },
      ],
    };

    await saveTransactionsAsMonthlyStatement("2026-10", sample, storage);
    const loaded = await getMonthlyStatement("2026-10", storage);
    expect(loaded).toEqual(sample);
    expect(store.has("expense/Statements/Consolidated/2026-10.json")).toBe(true);

    const pdf = Buffer.from("%PDF-1.4 mock summary");
    await saveMonthlyStatementPdf("2026-10", pdf, storage);
    const loadedPdf = await getMonthlyStatementPdf("2026-10", storage);
    expect(loadedPdf.toString("utf8")).toBe("%PDF-1.4 mock summary");
    expect(store.has("expense/Statements/Consolidated/2026-10.pdf")).toBe(true);

    await expect(getMonthlyStatement("2020-01", storage)).rejects.toThrow(StorageNotFoundError);
  });
});
