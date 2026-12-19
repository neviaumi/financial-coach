import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { NetworkError } from "@app/lib/fetch";
import { AgyCliClient, buildAgyArgs, extractJsonFromAgyStdout } from "./ai-client.ts";

const tempDirs: string[] = [];

function createTempBin(scriptContent: string): { dir: string; binPath: string } {
  const dir = mkdtempSync(join(tmpdir(), "fc-agy-test-"));
  tempDirs.push(dir);
  const binPath = join(dir, "fake-agy");
  writeFileSync(binPath, scriptContent, "utf8");
  chmodSync(binPath, 0o755);
  return { dir, binPath };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("buildAgyArgs", () => {
  it("omits --model by default so agy uses the host default model, and passes --model when explicitly set", () => {
    const defaultArgs = buildAgyArgs({
      project: "Financial Coach",
      addDirs: ["/home/david/my-apps/financial-coach"],
      prompt: "Hello",
    });

    expect(defaultArgs).toEqual([
      "--project",
      "Financial Coach",
      "--add-dir",
      "/home/david/my-apps/financial-coach",
      "--output-format",
      "json",
      "--mode",
      "accept-edits",
      "--disable-slash-commands",
      "--print",
      "Hello",
    ]);

    const explicitArgs = buildAgyArgs({
      model: "Gemini Neon (Medium)",
      prompt: "Hello",
    });
    expect(explicitArgs).toEqual([
      "--model",
      "Gemini Neon (Medium)",
      "--output-format",
      "json",
      "--mode",
      "accept-edits",
      "--disable-slash-commands",
      "--print",
      "Hello",
    ]);
  });
});

describe("extractJsonFromAgyStdout", () => {
  it("unwraps agy JSON envelope and strips markdown code fences", () => {
    const stdout = JSON.stringify({
      conversation_id: "abc-123",
      response: '```json\n{"transactions":[],"closingBalance":null}\n```',
    });

    expect(
      extractJsonFromAgyStdout<{ transactions: unknown[]; closingBalance: null }>(stdout),
    ).toEqual({
      transactions: [],
      closingBalance: null,
    });
  });

  it("throws a clear error when agy reports denied_actions without a response", () => {
    const stdout = JSON.stringify({
      response: "",
      denied_actions: [{ display_name: "run_command" }],
    });

    expect(() => extractJsonFromAgyStdout(stdout)).toThrow(/denied_actions|permission/i);
  });
});

describe("AgyCliClient subprocess execution", () => {
  it("spawns agy with expected flags and parses extractStatement and classifyStatement responses", async () => {
    const { dir, binPath } = createTempBin(`#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
const callsPath = process.env.AGY_TEST_CALLS_PATH;
const existing = fs.existsSync(callsPath) ? JSON.parse(fs.readFileSync(callsPath, "utf8")) : [];
existing.push(args);
fs.writeFileSync(callsPath, JSON.stringify(existing));

const prompt = args[args.length - 1];
if (prompt.includes("Statement text:")) {
  process.stdout.write(JSON.stringify({
    response: "\`\`\`json\\n" + JSON.stringify({
      transactions: [{
        bookingDate: "2026-10-12",
        transactionAmount: { amount: "-15.50", currency: "GBP" },
        creditorName: "Lidl",
        remittanceInformationUnstructured: "Lidl GB",
        institution: { bankName: "Chase", accountNumber: "35256112", accountType: "Current" }
      }],
      closingBalance: { referenceDate: "2026-10-31", amount: "1000.00", currency: "GBP", accountType: "Current" }
    }) + "\\n\`\`\`"
  }));
} else {
  process.stdout.write(JSON.stringify({
    response: JSON.stringify({
      mccByTransactionId: { txn_2026_10_001: "5411" },
      aiReview: {
        insightSummary: { plain: "Summary", html: "<p>Summary</p>" },
        analysisRationale: [],
        actionPlan: []
      }
    })
  }));
}
`);
    const callsPath = join(dir, "calls.json");
    process.env.AGY_TEST_CALLS_PATH = callsPath;
    try {
      const client = new AgyCliClient({
        cliBin: binPath,
        project: "Financial Coach",
        addDirs: [dir],
        cwd: dir,
        retryOptions: { baseDelayMs: 1, maxWaitMs: 2 },
      });

      const extracted = await client.extractStatement({
        yearMonth: "2026-10",
        period: { start: "2026-10-01", end: "2026-10-31" },
        source: "Chase/2026-10.pdf",
        text: "Lidl GB -15.50",
      });
      expect(extracted.transactions).toHaveLength(1);
      expect(extracted.closingBalance?.amount).toBe("1000.00");

      const classified = await client.classifyStatement({
        yearMonth: "2026-10",
        statement: {
          period: { start: "2026-10-01", end: "2026-10-31" },
          balance: { referenceDate: "2026-10-31", amount: { amount: "1000.00", currency: "GBP" } },
          transactions: [
            {
              bookingDate: "2026-10-12",
              bookingDateTime: "2026-10-12T00:00:00Z",
              transactionAmount: { amount: "-15.50", currency: "GBP" },
              remittanceInformationUnstructured: "Lidl GB",
              to: "Lidl GB",
              internalTransactionId: "txn_2026_10_001",
              institution: { bankName: "Chase", accountNumber: "35256112", accountType: "Current" },
              source: "Chase/2026-10.pdf",
            },
          ],
        },
        priorStatement: null,
      });
      expect(classified.mccByTransactionId.txn_2026_10_001).toBe("5411");
      expect(classified.aiReview?.insightSummary.plain).toBe("Summary");

      const recordedCalls = JSON.parse(readFileSync(callsPath, "utf8")) as string[][];
      expect(recordedCalls).toHaveLength(2);
      expect(recordedCalls[0]).not.toContain("--model");
      expect(recordedCalls[0]).toContain("--project");
      expect(recordedCalls[0]).toContain("Financial Coach");
      expect(recordedCalls[0]).toContain("--output-format");
      expect(recordedCalls[0]).toContain("json");
      expect(recordedCalls[0]).toContain("--mode");
      expect(recordedCalls[0]).toContain("accept-edits");
      expect(recordedCalls[0]).toContain("--disable-slash-commands");
    } finally {
      delete process.env.AGY_TEST_CALLS_PATH;
    }
  });

  it("retries transient non-zero exits and succeeds on a later attempt", async () => {
    const { dir, binPath } = createTempBin(`#!/usr/bin/env node
const fs = require("node:fs");
const countFile = ${JSON.stringify(join(tmpdir(), `fc-agy-count-${Date.now()}`))};
const count = fs.existsSync(countFile) ? Number(fs.readFileSync(countFile, "utf8")) + 1 : 1;
fs.writeFileSync(countFile, String(count));
if (count < 3) {
  process.stderr.write("temporary error");
  process.exit(1);
}
fs.rmSync(countFile, { force: true });
process.stdout.write(JSON.stringify({ response: '{"transactions":[],"closingBalance":null}' }));
`);

    const client = new AgyCliClient({
      cliBin: binPath,
      cwd: dir,
      retryOptions: { maxRetries: 4, baseDelayMs: 1, maxWaitMs: 2 },
    });

    const result = await client.extractStatement({
      yearMonth: "2026-10",
      period: { start: "2026-10-01", end: "2026-10-31" },
      source: "Chase/2026-10.pdf",
      text: "empty",
    });
    expect(result.transactions).toEqual([]);
  });

  it("fails fast on ENOENT when agy binary does not exist", async () => {
    const client = new AgyCliClient({
      cliBin: "/nonexistent/path/to/agy-binary",
      retryOptions: { maxRetries: 4, baseDelayMs: 1, maxWaitMs: 2 },
    });

    await expect(
      client.extractStatement({
        yearMonth: "2026-10",
        period: { start: "2026-10-01", end: "2026-10-31" },
        source: "Chase/2026-10.pdf",
        text: "empty",
      }),
    ).rejects.toThrow(/ENOENT|not found/i);
  });

  it("throws NetworkError after exhausting retry attempts on repeated failure", async () => {
    const { dir, binPath } = createTempBin(`#!/usr/bin/env node
process.stderr.write("upstream failure");
process.exit(1);
`);

    const client = new AgyCliClient({
      cliBin: binPath,
      cwd: dir,
      retryOptions: { maxRetries: 2, baseDelayMs: 1, maxWaitMs: 2 },
    });

    await expect(
      client.extractStatement({
        yearMonth: "2026-10",
        period: { start: "2026-10-01", end: "2026-10-31" },
        source: "Chase/2026-10.pdf",
        text: "empty",
      }),
    ).rejects.toThrow(NetworkError);
  });

  it("kills the subprocess and throws when timeoutMs is exceeded", async () => {
    const { dir, binPath } = createTempBin(`#!/usr/bin/env node
setTimeout(() => process.exit(0), 5000);
`);

    const client = new AgyCliClient({
      cliBin: binPath,
      cwd: dir,
      timeoutMs: 100,
      retryOptions: { maxRetries: 0, baseDelayMs: 1, maxWaitMs: 2 },
    });

    await expect(
      client.extractStatement({
        yearMonth: "2026-10",
        period: { start: "2026-10-01", end: "2026-10-31" },
        source: "Chase/2026-10.pdf",
        text: "empty",
      }),
    ).rejects.toThrow(/timed out/i);
  });
});
