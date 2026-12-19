import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { StorageClient, StorageNotFoundError } from "./storage.ts";

interface StoredObject {
  body: Buffer;
  contentType: string;
}

describe("StorageClient", () => {
  let server: Server;
  let baseUrl: string;
  let objects: Map<string, StoredObject>;

  beforeEach(async () => {
    objects = new Map();
    server = createServer(async (req, res) => {
      const requestUrl = new URL(req.url ?? "/", "http://127.0.0.1");

      if (req.method === "GET" && requestUrl.pathname === "/search") {
        const prefix = requestUrl.searchParams.get("prefix") ?? "";
        const files = [...objects.entries()]
          .filter(([key]) => key.startsWith(prefix))
          .map(([key, obj]) => ({
            path: key,
            blob_url: `${baseUrl}/${key.split("/").map(encodeURIComponent).join("/")}`,
            size: obj.body.length,
            content_type: obj.contentType,
          }));
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ prefixes: [], files }));
        return;
      }

      const decodedPath = requestUrl.pathname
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
        objects.set(decodedPath, {
          body,
          contentType: req.headers["content-type"] ?? "application/octet-stream",
        });
        res.writeHead(201, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ path: decodedPath, size: body.length }));
        return;
      }

      if (req.method === "GET") {
        const found = objects.get(decodedPath);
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
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterEach(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("uploads, searches, and reads JSON and binary files including paths with spaces", async () => {
    const client = new StorageClient({
      baseUrl,
      statementsPrefix: "expense/Statements",
      retryOptions: { baseDelayMs: 1, maxWaitMs: 2 },
    });

    await client.putFile(
      "expense/Statements/AMEX/2026-10 Statement.pdf",
      Buffer.from("%PDF-1.4 sample"),
      "application/pdf",
    );
    await client.putFile(
      "expense/Statements/Consolidated/2026-10.json",
      JSON.stringify({ period: { start: "2026-10-01", end: "2026-10-31" } }),
      "application/json",
    );

    const search = await client.searchFiles("expense/Statements/", true);
    expect(search.files.map((file) => file.path).sort()).toEqual([
      "expense/Statements/AMEX/2026-10 Statement.pdf",
      "expense/Statements/Consolidated/2026-10.json",
    ]);

    const pdfBytes = await client.getFile("expense/Statements/AMEX/2026-10 Statement.pdf");
    expect(pdfBytes.toString("utf8")).toBe("%PDF-1.4 sample");

    const parsed = await client.getJson<{ period: { start: string; end: string } }>(
      "expense/Statements/Consolidated/2026-10.json",
    );
    expect(parsed).toEqual({ period: { start: "2026-10-01", end: "2026-10-31" } });
  });

  it("throws StorageNotFoundError on 404 responses", async () => {
    const client = new StorageClient({
      baseUrl,
      statementsPrefix: "expense/Statements",
      retryOptions: { baseDelayMs: 1, maxWaitMs: 2 },
    });

    await expect(client.getJson("expense/Statements/Consolidated/2099-01.json")).rejects.toThrow(
      StorageNotFoundError,
    );
  });
});
