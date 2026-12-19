import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { StorageClient } from "@app/lib/storage";
import type { Statement } from "@app/bank-statement/types";
import { createApp } from "../app.ts";
import { createStatementsApp } from "./handlers.ts";

describe("GET /api/statements handlers", () => {
  let server: Server;
  let storage: StorageClient;
  let failWith503 = false;
  let searchFilesList: string[] = [];

  const sampleStatement: Statement = {
    period: { start: "2026-10-01", end: "2026-10-31" },
    balance: { referenceDate: "2026-10-31", amount: { amount: "500.00", currency: "GBP" } },
    transactions: [
      {
        bookingDate: "2026-10-05",
        bookingDateTime: "2026-10-05T12:00:00Z",
        transactionAmount: { amount: "-12.50", currency: "GBP" },
        remittanceInformationUnstructured: "Coffee Shop",
        to: "Coffee Shop",
        merchantCategoryCode: "5812",
        internalTransactionId: "txn_2026_10_001",
        institution: {
          bankName: "Chase",
          accountNumber: "35256112",
          accountType: "Current",
        },
        source: "Chase/2026-10.pdf",
      },
    ],
  };

  beforeEach(async () => {
    failWith503 = false;
    searchFilesList = [
      "expense/Statements/Consolidated/2026-10.json",
      "expense/Statements/Consolidated/2026-10.pdf",
      "expense/Statements/Consolidated/2026-09.json",
      "expense/Statements/Consolidated/2025-12.json",
      "expense/Statements/Consolidated/2026-11.pdf",
      "expense/Statements/Consolidated/2026-13.json",
      "expense/Statements/Consolidated/notes.txt",
      "expense/Statements/Consolidated/archive/2024-01.json",
    ];
    server = createServer((req, res) => {
      const requestUrl = new URL(req.url ?? "/", "http://127.0.0.1");

      if (failWith503) {
        res.writeHead(503, { "Content-Type": "text/plain" });
        res.end("storage unavailable");
        return;
      }

      if (requestUrl.pathname === "/search") {
        const prefix = requestUrl.searchParams.get("prefix") ?? "";
        const recursive = requestUrl.searchParams.get("recursive") !== "false";
        const files = searchFilesList
          .filter((key) => {
            if (!key.startsWith(prefix)) return false;
            if (recursive) return true;
            return !key.slice(prefix.length).includes("/");
          })
          .map((key) => ({
            path: key,
            blob_url: `http://127.0.0.1/${key}`,
            size: 100,
            content_type: key.endsWith(".pdf") ? "application/pdf" : "application/json",
          }));
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ prefixes: [], files }));
        return;
      }

      if (req.url === "/expense/Statements/Consolidated/2026-10.json") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(sampleStatement));
        return;
      }

      if (req.url === "/expense/Statements/Consolidated/2026-10.pdf") {
        res.writeHead(200, { "Content-Type": "application/pdf" });
        res.end(Buffer.from("%PDF-1.4 statement"));
        return;
      }

      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ detail: "Not found" }));
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address() as AddressInfo;
    storage = new StorageClient({
      baseUrl: `http://127.0.0.1:${address.port}`,
      statementsPrefix: "expense/Statements",
      retryOptions: { maxRetries: 1, baseDelayMs: 1, maxWaitMs: 2 },
    });
  });

  afterEach(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("serves JSON, CSV, and PDF from shared local file storage", async () => {
    const app = createStatementsApp(storage);

    const jsonRes = await app.request("/2026-10.json");
    expect(jsonRes.status).toBe(200);
    expect(await jsonRes.json()).toEqual(sampleStatement);

    const csvRes = await app.request("/2026-10.csv");
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers.get("content-type")).toContain("text/csv");
    const csvText = await csvRes.text();
    expect(csvText).toContain("Coffee Shop");

    const pdfRes = await app.request("/2026-10.pdf");
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers.get("content-type")).toBe("application/pdf");
    expect(pdfRes.headers.get("content-disposition")).toContain("inline");
    expect(await pdfRes.text()).toBe("%PDF-1.4 statement");
  });

  it("maps invalid yearMonth to 400, missing file to 404, and storage outage to 502", async () => {
    const app = createStatementsApp(storage);

    expect((await app.request("/2026-13.json")).status).toBe(400);
    expect((await app.request("/2020-01.json")).status).toBe(404);
    expect((await app.request("/2020-01.csv")).status).toBe(404);
    expect((await app.request("/2020-01.pdf")).status).toBe(404);

    failWith503 = true;
    expect((await app.request("/2026-10.json")).status).toBe(502);
    expect((await app.request("/2026-10.pdf")).status).toBe(502);
    expect((await app.request("/")).status).toBe(502);
  });

  it("lists available consolidated statements via GET /api/statements and preserves read routes", async () => {
    const app = createApp({ storage });

    const listRes = await app.request("/api/statements");
    expect(listRes.status).toBe(200);
    expect(await listRes.json()).toEqual({
      data: [
        { year: 2026, month: 10 },
        { year: 2026, month: 9 },
        { year: 2025, month: 12 },
      ],
    });

    expect((await app.request("/api/statements/2026-10.json")).status).toBe(200);
    expect((await app.request("/api/statements/2026-10.csv")).status).toBe(200);
    expect((await app.request("/api/statements/2026-10.pdf")).status).toBe(200);

    searchFilesList = [];
    const emptyRes = await app.request("/api/statements");
    expect(emptyRes.status).toBe(200);
    expect(await emptyRes.json()).toEqual({ data: [] });

    failWith503 = true;
    const outageRes = await app.request("/api/statements");
    expect(outageRes.status).toBe(502);
    expect(await outageRes.json()).toHaveProperty("error");
  });
});
