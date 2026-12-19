import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import {
  DEFAULT_MAX_RETRIES,
  DEFAULT_MAX_WAIT_MS,
  NetworkError,
  calculateBackoffDelayMs,
  fetchWithRetry,
} from "./fetch.ts";

let activeServer: Server | undefined;

async function startServer(
  handler: Parameters<typeof createServer>[1],
): Promise<{ url: string; server: Server }> {
  const server = createServer(handler);
  activeServer = server;
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${address.port}`, server };
}

afterEach(async () => {
  if (activeServer) {
    const server = activeServer;
    activeServer = undefined;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

describe("calculateBackoffDelayMs", () => {
  it("doubles exponentially and caps at 60 seconds by default", () => {
    expect(DEFAULT_MAX_RETRIES).toBe(8);
    expect(DEFAULT_MAX_WAIT_MS).toBe(60_000);
    expect(calculateBackoffDelayMs(1)).toBe(1_000);
    expect(calculateBackoffDelayMs(2)).toBe(2_000);
    expect(calculateBackoffDelayMs(3)).toBe(4_000);
    expect(calculateBackoffDelayMs(6)).toBe(32_000);
    expect(calculateBackoffDelayMs(7)).toBe(60_000);
    expect(calculateBackoffDelayMs(8)).toBe(60_000);
  });
});

describe("fetchWithRetry", () => {
  it("retries transient 503 responses and resolves when a later attempt succeeds", async () => {
    let attempts = 0;
    const { url } = await startServer((_req, res) => {
      attempts += 1;
      if (attempts < 3) {
        res.writeHead(503, { "Content-Type": "text/plain" });
        res.end("temporarily unavailable");
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    });

    const resp = await fetchWithRetry(`${url}/ping`, undefined, {
      baseDelayMs: 5,
      maxWaitMs: 20,
    });
    expect(resp.status).toBe(200);
    expect(attempts).toBe(3);
  });

  it("fails fast on deterministic 404 without retrying", async () => {
    let attempts = 0;
    const { url } = await startServer((_req, res) => {
      attempts += 1;
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("missing");
    });

    const resp = await fetchWithRetry(`${url}/missing`, undefined, {
      baseDelayMs: 5,
    });
    expect(resp.status).toBe(404);
    expect(attempts).toBe(1);
  });

  it("throws NetworkError mentioning a network error after exhausting 8 retries", async () => {
    let attempts = 0;
    const { url } = await startServer((_req, res) => {
      attempts += 1;
      res.writeHead(502, { "Content-Type": "text/plain" });
      res.end("bad gateway");
    });

    await expect(
      fetchWithRetry(`${url}/down`, undefined, {
        maxRetries: 8,
        baseDelayMs: 1,
        maxWaitMs: 2,
      }),
    ).rejects.toThrow(NetworkError);
    expect(attempts).toBe(9);
  });

  it("fails immediately on pre-aborted AbortSignal without making requests", async () => {
    let attempts = 0;
    const { url } = await startServer((_req, res) => {
      attempts += 1;
      res.writeHead(200, { "Content-Type": "text/plain" });
      res.end("ok");
    });

    const controller = new AbortController();
    controller.abort();

    await expect(
      fetchWithRetry(
        `${url}/ping`,
        { signal: controller.signal },
        { maxRetries: 5, baseDelayMs: 100 },
      ),
    ).rejects.toThrow(/abort/i);
    expect(attempts).toBe(0);
  });

  it("cancels backoff sleep immediately when AbortSignal aborts after a retryable response", async () => {
    let attempts = 0;
    const { url } = await startServer((_req, res) => {
      attempts += 1;
      res.writeHead(503, { "Content-Type": "text/plain" });
      res.end("unavailable");
    });

    const controller = new AbortController();
    const startedAt = Date.now();
    const timer = setTimeout(() => controller.abort(), 25);

    try {
      await expect(
        fetchWithRetry(
          `${url}/slow-retry`,
          { signal: controller.signal },
          { maxRetries: 5, baseDelayMs: 10_000, maxWaitMs: 10_000 },
        ),
      ).rejects.toThrow(/abort/i);
    } finally {
      clearTimeout(timer);
    }

    const elapsedMs = Date.now() - startedAt;
    expect(attempts).toBe(1);
    expect(elapsedMs).toBeLessThan(1_000);
  });
});
