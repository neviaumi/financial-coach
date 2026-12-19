import { spawn } from "node:child_process";
import {
  DEFAULT_BASE_DELAY_MS,
  DEFAULT_MAX_RETRIES,
  DEFAULT_MAX_WAIT_MS,
  NetworkError,
  calculateBackoffDelayMs,
  type RetryOptions,
} from "@app/lib/fetch";
import type { Institution, Statement } from "@app/bank-statement/types";
import type { YearMonthCode } from "@app/bank-statement/year-month-code";

export const DEFAULT_AGY_CLI_BIN = "agy";
export const DEFAULT_AGY_TIMEOUT_MS = 300_000;

export interface ExtractedBalance {
  bankName?: string;
  accountNumber?: string;
  referenceDate: string;
  amount: string;
  currency: string;
  accountType: string;
}

export interface ExtractedTransactionDraft {
  bookingDate: string;
  valueDate?: string;
  transactionAmount: {
    amount: string;
    currency: string;
  };
  creditorName?: string;
  remittanceInformationUnstructured: string;
  institution: Institution;
}

export interface StatementExtractionOutput {
  transactions: ExtractedTransactionDraft[];
  closingBalance: ExtractedBalance | null;
}

export interface StatementClassificationOutput {
  mccByTransactionId: Record<string, string>;
  aiReview?: Statement["aiReview"];
}

export interface AgyCliClientOptions {
  cliBin?: string;
  model?: string;
  project?: string;
  addDirs?: string[];
  cwd?: string;
  timeoutMs?: number;
  retryOptions?: RetryOptions;
}

interface AgyJsonEnvelope {
  response?: unknown;
  content?: unknown;
  message?: unknown;
  text?: unknown;
  denied_actions?: Array<string | { display_name?: string; action?: string }>;
}

class NonRetryableAgyError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "NonRetryableAgyError";
  }
}

export function buildAgyArgs(params: {
  model?: string;
  project?: string;
  addDirs?: string[];
  prompt: string;
}): string[] {
  const args: string[] = [];
  if (params.model) {
    args.push("--model", params.model);
  }
  if (params.project) {
    args.push("--project", params.project);
  }
  for (const dir of params.addDirs ?? []) {
    args.push("--add-dir", dir);
  }
  args.push("--output-format", "json");
  args.push("--mode", "accept-edits");
  args.push("--disable-slash-commands");
  args.push("--print", params.prompt);
  return args;
}

function stripMarkdownJsonFence(raw: string): string {
  const trimmed = raw.trim();
  const fencedMatch = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return fencedMatch ? fencedMatch[1].trim() : trimmed;
}

export function extractJsonFromAgyStdout<T>(stdoutText: string, context = "agy turn"): T {
  const trimmed = stdoutText.trim();
  if (!trimmed) {
    throw new Error(`agy CLI returned empty stdout during ${context}.`);
  }

  let parsedEnvelope: unknown;
  try {
    parsedEnvelope = JSON.parse(trimmed);
  } catch (error) {
    throw new Error(
      `agy CLI stdout was not valid JSON during ${context}: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }

  if (typeof parsedEnvelope === "object" && parsedEnvelope !== null) {
    const envelope = parsedEnvelope as AgyJsonEnvelope;
    const rawReply = envelope.response ?? envelope.content ?? envelope.message ?? envelope.text;
    if (typeof rawReply === "string" && rawReply.trim().length > 0) {
      const cleaned = stripMarkdownJsonFence(rawReply);
      try {
        return JSON.parse(cleaned) as T;
      } catch (error) {
        throw new Error(
          `agy CLI returned invalid JSON payload during ${context}: ${error instanceof Error ? error.message : String(error)}`,
          { cause: error },
        );
      }
    }

    if (Array.isArray(envelope.denied_actions) && envelope.denied_actions.length > 0) {
      const names = envelope.denied_actions
        .map((action) =>
          typeof action === "string" ? action : (action.display_name ?? action.action ?? "unknown"),
        )
        .join(", ");
      throw new NonRetryableAgyError(
        `agy CLI denied_actions (${names}) blocked permission in headless mode during ${context}.`,
      );
    }
  }

  throw new Error(`agy CLI returned no usable JSON response during ${context}.`);
}

function isNonRetryableMessage(message: string): boolean {
  const normalized = message.toLowerCase();
  return (
    normalized.includes("interrupted") ||
    normalized.includes("sigterm") ||
    normalized.includes("sigint") ||
    normalized.includes("invalid model selection")
  );
}

function sleep(delayMs: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, delayMs));
}

export class AgyCliClient {
  private readonly cliBin: string;
  private readonly model: string | undefined;
  private readonly project: string | undefined;
  private readonly addDirs: string[];
  private readonly cwd: string | undefined;
  private readonly timeoutMs: number;
  private readonly retryOptions: RetryOptions;

  constructor(options: AgyCliClientOptions = {}) {
    this.cliBin = options.cliBin ?? DEFAULT_AGY_CLI_BIN;
    this.model = options.model;
    this.project = options.project;
    this.addDirs = options.addDirs ?? [];
    this.cwd = options.cwd;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_AGY_TIMEOUT_MS;
    this.retryOptions = options.retryOptions ?? {};
  }

  private runSubprocess(args: string[], context: string): Promise<string> {
    return new Promise((resolve, reject) => {
      const child = spawn(this.cliBin, args, {
        cwd: this.cwd,
        env: process.env,
        stdio: ["ignore", "pipe", "pipe"],
      });

      const stdoutChunks: Buffer[] = [];
      const stderrChunks: Buffer[] = [];
      let timedOut = false;

      const timer = setTimeout(() => {
        timedOut = true;
        child.kill("SIGKILL");
      }, this.timeoutMs);

      child.stdout.on("data", (chunk: Buffer) => {
        stdoutChunks.push(chunk);
      });
      child.stderr.on("data", (chunk: Buffer) => {
        stderrChunks.push(chunk);
      });

      child.on("error", (error: NodeJS.ErrnoException) => {
        clearTimeout(timer);
        if (error.code === "ENOENT") {
          reject(
            new NonRetryableAgyError(
              `agy CLI binary '${this.cliBin}' not found (ENOENT) during ${context}.`,
              { cause: error },
            ),
          );
          return;
        }
        reject(error);
      });

      child.on("close", (code, signal) => {
        clearTimeout(timer);
        const stdoutText = Buffer.concat(stdoutChunks).toString("utf8").trim();
        const stderrText = Buffer.concat(stderrChunks).toString("utf8").trim();

        if (timedOut) {
          reject(
            new NonRetryableAgyError(
              `agy CLI timed out after ${this.timeoutMs}ms during ${context}.`,
            ),
          );
          return;
        }

        if (code !== 0) {
          const detail = stderrText || stdoutText || `exit code ${code ?? signal ?? "unknown"}`;
          const message = `agy CLI failed during ${context}: ${detail}`;
          if (signal === "SIGINT" || signal === "SIGTERM" || isNonRetryableMessage(detail)) {
            reject(new NonRetryableAgyError(message));
            return;
          }
          reject(new Error(message));
          return;
        }

        resolve(stdoutText);
      });
    });
  }

  private async runJsonPrompt<T>(
    systemPrompt: string,
    userPrompt: string,
    context: string,
  ): Promise<T> {
    const combinedPrompt = [
      systemPrompt,
      "",
      "Respond strictly with the raw JSON object only. Do not modify any files or call tools.",
      "",
      userPrompt,
    ].join("\n");

    const args = buildAgyArgs({
      model: this.model,
      project: this.project,
      addDirs: this.addDirs,
      prompt: combinedPrompt,
    });

    const maxRetries = this.retryOptions.maxRetries ?? DEFAULT_MAX_RETRIES;
    const baseDelayMs = this.retryOptions.baseDelayMs ?? DEFAULT_BASE_DELAY_MS;
    const maxWaitMs = this.retryOptions.maxWaitMs ?? DEFAULT_MAX_WAIT_MS;
    const totalAttempts = maxRetries + 1;
    let lastError: unknown;

    for (let attempt = 1; attempt <= totalAttempts; attempt += 1) {
      try {
        const stdout = await this.runSubprocess(args, context);
        return extractJsonFromAgyStdout<T>(stdout, context);
      } catch (error) {
        if (error instanceof NonRetryableAgyError) {
          throw error;
        }
        lastError = error;
      }

      if (attempt < totalAttempts) {
        await sleep(calculateBackoffDelayMs(attempt, baseDelayMs, maxWaitMs));
      }
    }

    const detail = lastError instanceof Error ? lastError.message : String(lastError);
    throw new NetworkError(
      `A network error occurred while invoking agy CLI during ${context} after ${totalAttempts} attempts (${detail}).`,
      { cause: lastError },
    );
  }

  async extractStatement(params: {
    yearMonth: YearMonthCode;
    period: { start: string; end: string };
    source: string;
    text: string;
  }): Promise<StatementExtractionOutput> {
    const systemPrompt = [
      "You are a financial statement extraction engine.",
      "Extract strictly factual transactions falling within the requested period based on Transaction Date (bookingDate).",
      "Keep both sides of internal transfers and credit card repayments.",
      "Use signed 2-decimal strings for amounts (negative for outflows/purchases, positive for inflows/credits/refunds).",
      "Return ONLY valid JSON with shape:",
      '{"transactions":[{"bookingDate":"YYYY-MM-DD","valueDate":"YYYY-MM-DD","transactionAmount":{"amount":"-12.34","currency":"GBP"},"creditorName":"Merchant","remittanceInformationUnstructured":"Details","institution":{"bankName":"AMEX|Barclays|Chase|HSBC","accountNumber":"...","accountType":"Current|Saving|Credit|Joint","softCode":"..."}}],"closingBalance":{"bankName":"AMEX|Barclays|Chase|HSBC","accountNumber":"...","referenceDate":"YYYY-MM-DD","amount":"1234.56","currency":"GBP","accountType":"Current|Saving|Credit|Joint"}|null}',
    ].join(" ");

    const userPrompt = [
      `Target month: ${params.yearMonth} (${params.period.start} to ${params.period.end})`,
      `Source file: ${params.source}`,
      "Statement text:",
      params.text,
    ].join("\n\n");

    const output = await this.runJsonPrompt<Partial<StatementExtractionOutput>>(
      systemPrompt,
      userPrompt,
      `extraction for ${params.source}`,
    );

    return {
      transactions: Array.isArray(output.transactions) ? output.transactions : [],
      closingBalance: output.closingBalance ?? null,
    };
  }

  async classifyStatement(params: {
    yearMonth: YearMonthCode;
    statement: Statement;
    priorStatement: Statement | null;
  }): Promise<StatementClassificationOutput> {
    const systemPrompt = [
      "You are a UK personal finance classification and coaching assistant.",
      "Assign a 4-digit Merchant Category Code (MCC) string to each transaction by internalTransactionId.",
      "MCC ranges: 0001-1499 Agriculture, 1500-2999 Contractors, 3000-3350 Airlines, 3351-3500 Car Rental, 3501-3999 Hotels/Stay, 4000-4799 Transport, 4800-4999 Utilities/TV, 5000-5599 Retail (5411 groceries, 5251 DIY, 5541 petrol), 5600-5699 Clothing, 5700-7299 Misc Shops (5812/5814 dining, 5912 pharmacy, 5999 marketplace), 7300-7999 Business/Fun, 8000-8999 Professional, 9000-9999 Government.",
      "Also produce aiReview with insightSummary, analysisRationale (array), and actionPlan (array), each item having {plain, html}.",
      "Return ONLY valid JSON with shape:",
      '{"mccByTransactionId":{"txn_...":"5411"},"aiReview":{"insightSummary":{"plain":"...","html":"<p>...</p>"},"analysisRationale":[{"plain":"...","html":"..."}],"actionPlan":[{"plain":"...","html":"..."}]}}',
    ].join(" ");

    const userPrompt = JSON.stringify({
      yearMonth: params.yearMonth,
      balance: params.statement.balance,
      period: params.statement.period,
      priorBalance: params.priorStatement?.balance ?? null,
      transactions: params.statement.transactions.map((txn) => ({
        internalTransactionId: txn.internalTransactionId,
        bookingDate: txn.bookingDate,
        bankName: txn.institution.bankName,
        accountType: txn.institution.accountType,
        to: txn.to,
        amount: txn.transactionAmount,
      })),
    });

    const output = await this.runJsonPrompt<Partial<StatementClassificationOutput>>(
      systemPrompt,
      userPrompt,
      `classification for ${params.yearMonth}`,
    );

    return {
      mccByTransactionId: output.mccByTransactionId ?? {},
      aiReview: output.aiReview,
    };
  }
}
