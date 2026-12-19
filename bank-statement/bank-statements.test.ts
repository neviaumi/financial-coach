import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { NetworkError } from "@app/lib/fetch";
import { StorageClient, StorageNotFoundError, type StorageFileItem } from "@app/lib/storage";
import {
  getMonthlyStatement,
  getMonthlyStatementPdf,
  listAvailableMonthlyStatements,
  parseConsolidatedStatementPeriods,
  saveMonthlyStatementPdf,
  saveTransactionsAsMonthlyStatement,
} from "./bank-statements.ts";
import type { Statement } from "./types.ts";

describe("bank-statements storage persistence", () => {
  let server: Server;
  let storage: StorageClient;
  let store: Map<string, { body: Buffer; contentType: string }>;
  let failWith503 = false;

  beforeEach(async () => {
    store = new Map();
    failWith503 = false;
    server = createServer(async (req, res) => {
      const requestUrl = new URL(req.url ?? "/", "http://127.0.0.1");

      if (failWith503) {
        res.writeHead(503, { "Content-Type": "text/plain" });
        res.end("storage unavailable");
        return;
      }

      if (req.method === "GET" && requestUrl.pathname === "/search") {
        const prefix = requestUrl.searchParams.get("prefix") ?? "";
        const recursive = requestUrl.searchParams.get("recursive") !== "false";
        const files = [...store.entries()]
          .filter(([key]) => {
            if (!key.startsWith(prefix)) return false;
            if (recursive) return true;
            const remainder = key.slice(prefix.length);
            return !remainder.includes("/");
          })
          .map(([key, obj]) => ({
            path: key,
            blob_url: `http://127.0.0.1/${key.split("/").map(encodeURIComponent).join("/")}`,
            size: obj.body.length,
            content_type: obj.contentType,
          }));
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ prefixes: [], files }));
        return;
      }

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

  it("parses, deduplicates, filters, and sorts consolidated statement periods newest-first", () => {
    const fileItem = (path: string): StorageFileItem => ({
      path,
      blob_url: `http://storage/${path}`,
      size: 100,
      content_type: "application/json",
    });

    const periods = parseConsolidatedStatementPeriods(
      [
        fileItem("expense/Statements/Consolidated/2025-11.json"),
        fileItem("expense/Statements/Consolidated/2026-01.json"),
        fileItem("expense/Statements/Consolidated/2026-02.json"),
        fileItem("expense/Statements/Consolidated/2026-02.json"),
        fileItem("expense/Statements/Consolidated/2025-12.json"),
        fileItem("expense/Statements/Consolidated/2026-03.pdf"),
        fileItem("expense/Statements/Consolidated/2026-13.json"),
        fileItem("expense/Statements/Consolidated/2026-00.json"),
        fileItem("expense/Statements/Consolidated/notes.txt"),
        fileItem("expense/Statements/Consolidated/2026-02.json.tmp"),
        fileItem("expense/Statements/Consolidated/archive/2024-01.json"),
        fileItem("expense/Statements/AMEX/2026-02.json"),
      ],
      "/expense/Statements/",
    );

    expect(periods).toEqual([
      { year: 2026, month: 2 },
      { year: 2026, month: 1 },
      { year: 2025, month: 12 },
      { year: 2025, month: 11 },
    ]);
  });

  it("lists available consolidated monthly statements from shared storage", async () => {
    expect(await listAvailableMonthlyStatements(storage)).toEqual([]);

    store.set("expense/Statements/Consolidated/2025-11.json", {
      body: Buffer.from("{}"),
      contentType: "application/json",
    });
    store.set("expense/Statements/Consolidated/2025-12.json", {
      body: Buffer.from("{}"),
      contentType: "application/json",
    });
    store.set("expense/Statements/Consolidated/2026-01.json", {
      body: Buffer.from("{}"),
      contentType: "application/json",
    });
    store.set("expense/Statements/Consolidated/2026-02.json", {
      body: Buffer.from("{}"),
      contentType: "application/json",
    });
    store.set("expense/Statements/Consolidated/2026-02.pdf", {
      body: Buffer.from("%PDF"),
      contentType: "application/pdf",
    });
    store.set("expense/Statements/Consolidated/2026-03.pdf", {
      body: Buffer.from("%PDF"),
      contentType: "application/pdf",
    });
    store.set("expense/Statements/Consolidated/2026-13.json", {
      body: Buffer.from("{}"),
      contentType: "application/json",
    });
    store.set("expense/Statements/Consolidated/archive/2024-01.json", {
      body: Buffer.from("{}"),
      contentType: "application/json",
    });

    expect(await listAvailableMonthlyStatements(storage)).toEqual([
      { year: 2026, month: 2 },
      { year: 2026, month: 1 },
      { year: 2025, month: 12 },
      { year: 2025, month: 11 },
    ]);

    failWith503 = true;
    await expect(listAvailableMonthlyStatements(storage)).rejects.toThrow(NetworkError);
  });
});
