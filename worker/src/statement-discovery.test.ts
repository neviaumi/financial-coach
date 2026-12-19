import { http, HttpResponse } from "msw/http";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { StorageClient } from "@app/lib/storage";
import { discoverCandidateStatements, isCandidateStatementPath } from "./statement-discovery.ts";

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

describe("isCandidateStatementPath", () => {
  it("includes PDFs closing in target and next months plus undated PDFs, excluding prior month, Consolidated, and non-PDFs", () => {
    expect(
      isCandidateStatementPath(
        `${STATEMENTS_PREFIX}/AMEX/AMEX_2026-09-07_Statement.pdf`,
        "2026-10",
        STATEMENTS_PREFIX,
      ),
    ).toBe(false);
    expect(
      isCandidateStatementPath(
        `${STATEMENTS_PREFIX}/Chase/Chase_2026-10-31_Statement.pdf`,
        "2026-10",
        STATEMENTS_PREFIX,
      ),
    ).toBe(true);
    expect(
      isCandidateStatementPath(
        `${STATEMENTS_PREFIX}/AMEX/AMEX_2026-11-07_Statement.pdf`,
        "2026-10",
        STATEMENTS_PREFIX,
      ),
    ).toBe(true);
    expect(
      isCandidateStatementPath(
        `${STATEMENTS_PREFIX}/HSBC/HSBC_2026-08-21_Statement.pdf`,
        "2026-10",
        STATEMENTS_PREFIX,
      ),
    ).toBe(false);
    expect(
      isCandidateStatementPath(
        `${STATEMENTS_PREFIX}/HSBC/HSBC_2026-12-21_Statement.pdf`,
        "2026-10",
        STATEMENTS_PREFIX,
      ),
    ).toBe(false);
    expect(
      isCandidateStatementPath(
        `${STATEMENTS_PREFIX}/Barclays/latest_export.pdf`,
        "2026-10",
        STATEMENTS_PREFIX,
      ),
    ).toBe(true);
    expect(
      isCandidateStatementPath(
        `${STATEMENTS_PREFIX}/Consolidated/2026-10.pdf`,
        "2026-10",
        STATEMENTS_PREFIX,
      ),
    ).toBe(false);
    expect(
      isCandidateStatementPath(`${STATEMENTS_PREFIX}/AMEX/notes.txt`, "2026-10", STATEMENTS_PREFIX),
    ).toBe(false);
  });
});

describe("discoverCandidateStatements", () => {
  it("requests recursive search and returns overlapping raw statement PDFs", async () => {
    const filePaths = [
      "expense/Statements/AMEX/AMEX_2026-11-07_Credit.pdf",
      "expense/Statements/Chase/Chase_2026-10_Current.pdf",
      "expense/Statements/Barclays/Barclays_2026-09_Current.pdf",
      "expense/Statements/HSBC/HSBC_2026-06_Current.pdf",
      "expense/Statements/Consolidated/2026-10.pdf",
      "expense/Statements/Consolidated/2026-10.json",
    ];

    let seenPrefix: string | null = null;
    let seenRecursive: string | null = null;

    server.use(
      http.get(`${STORAGE_BASE_URL}/search`, ({ request }) => {
        const url = new URL(request.url);
        seenPrefix = url.searchParams.get("prefix");
        seenRecursive = url.searchParams.get("recursive");
        return HttpResponse.json({
          prefixes: [],
          files: filePaths.map((path) => ({
            path,
            blob_url: `${STORAGE_BASE_URL}/${path}`,
            size: 100,
            content_type: "application/pdf",
          })),
        });
      }),
    );

    const storage = new StorageClient({
      baseUrl: STORAGE_BASE_URL,
      statementsPrefix: STATEMENTS_PREFIX,
      retryOptions: { baseDelayMs: 1, maxWaitMs: 2 },
    });

    const candidates = await discoverCandidateStatements(storage, "2026-10");
    expect(seenPrefix).toBe("expense/Statements/");
    expect(seenRecursive).toBe("true");
    expect(candidates.map((f) => f.path)).toEqual([
      "expense/Statements/AMEX/AMEX_2026-11-07_Credit.pdf",
      "expense/Statements/Chase/Chase_2026-10_Current.pdf",
    ]);
  });
});
