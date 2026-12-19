import { hostname } from "node:os";
import { resolve } from "node:path";
import { toYearMonthCode } from "@app/bank-statement/year-month-code";
import { createQueueClientFromEnv } from "@app/lib/queue";
import { createStorageClientFromEnv } from "@app/lib/storage";
import { AgyCliClient, DEFAULT_AGY_CLI_BIN, DEFAULT_AGY_TIMEOUT_MS } from "./src/ai-client.ts";
import { consolidateMonth } from "./src/consolidator.ts";
import { ConsolidationConsumer } from "./src/consumer.ts";
import { renderStatementPdf } from "./src/pdf-printer.ts";
import { extractPdfText } from "./src/pdf-text.ts";

const repoRoot = resolve(import.meta.dirname, "..");
const storage = createStorageClientFromEnv();
const queue = createQueueClientFromEnv();
const agyClient = new AgyCliClient({
  cliBin: process.env.AGY_CLI_BIN ?? DEFAULT_AGY_CLI_BIN,
  model: process.env.AGY_MODEL || "gemini-helium-medium",
  project: process.env.AGY_PROJECT || undefined,
  addDirs: [repoRoot],
  cwd: repoRoot,
  timeoutMs: Number(process.env.AGY_TIMEOUT_MS) || DEFAULT_AGY_TIMEOUT_MS,
});
const browserCdpUrl = process.env.BROWSER_CDP_URL ?? "http://127.0.0.1:9222";
const dashboardBaseUrl = process.env.DASHBOARD_BASE_URL ?? "https://finance.home.handy-david.dev";
const workerId = process.env.WORKER_ID ?? `financial-coach-worker-${hostname()}-${process.pid}`;

const consumer = new ConsolidationConsumer({
  queue,
  workerId,
  processJob: async (job) => {
    const yearMonth = toYearMonthCode(job.yearMonth);
    console.log(`[${workerId}] Starting consolidation job ${job.id} for ${yearMonth}`);
    await consolidateMonth(
      { yearMonth, period: job.period },
      {
        storage,
        extractText: extractPdfText,
        extractStatement: (params) => agyClient.extractStatement(params),
        classifyStatement: (params) => agyClient.classifyStatement(params),
        renderPdf: (targetMonth) =>
          renderStatementPdf({
            yearMonth: targetMonth,
            cdpUrl: browserCdpUrl,
            dashboardBaseUrl,
          }),
      },
    );
    console.log(`[${workerId}] Completed consolidation job ${job.id} for ${yearMonth}`);
  },
});

let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`Received ${signal}, shutting down worker...`);
  await consumer.stop();
  await queue.close();
  process.exit(0);
}

process.on("SIGINT", () => {
  void shutdown("SIGINT");
});
process.on("SIGTERM", () => {
  void shutdown("SIGTERM");
});

console.log(`[${workerId}] Listening for consolidation jobs on ${queue.queueName} (agy CLI)...`);
await consumer.start();
