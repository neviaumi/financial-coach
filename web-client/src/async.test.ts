import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Statement } from "@app/bank-statement/types";
import { getMonthlyStatement, listMonthlyStatements } from "./async.ts";

describe("async statement fetcher", () => {
  let server: Server;
  let baseUrl: string;
  let requestCount = 0;

  const sampleStatement: Statement = {
    period: { start: "2026-02-01", end: "2026-02-28" },
    balance: { referenceDate: "2026-02-28", amount: { amount: "1200.00", currency: "GBP" } },
    transactions: [],
  };

  beforeEach(async () => {
    requestCount = 0;
    server = createServer((req, res) => {
      requestCount += 1;
      if (req.url === "/api/statements") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            data: [
              { year: 2026, month: 2 },
              { year: 2025, month: 12 },
            ],
          }),
        );
        return;
      }
      if (req.url === "/api/statements/2026-02.json") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(sampleStatement));
        return;
      }
      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Not found" }));
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterEach(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("lists available statements and fetches a specific monthly statement", async () => {
    const retryOptions = { maxRetries: 1, baseDelayMs: 1, maxWaitMs: 2 };
    const entries = await listMonthlyStatements({ baseUrl, retryOptions });
    expect(entries).toEqual([
      { year: 2026, month: 2 },
      { year: 2025, month: 12 },
    ]);

    const statement = await getMonthlyStatement("2026-02", { baseUrl, retryOptions });
    expect(statement).toEqual(sampleStatement);

    await expect(getMonthlyStatement("2099-01", { baseUrl, retryOptions })).rejects.toThrow(/404/);
  });

  it("rejects immediately when AbortSignal is already aborted", async () => {
    const controller = new AbortController();
    controller.abort();

    await expect(listMonthlyStatements({ baseUrl, signal: controller.signal })).rejects.toThrow(
      /abort/i,
    );
    expect(requestCount).toBe(0);
  });
});
