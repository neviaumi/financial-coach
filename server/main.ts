import { serve } from "@hono/node-server";
import { createQueueClientFromEnv, type ConsolidationQueueClient } from "@app/lib/queue";
import { createStorageClientFromEnv } from "@app/lib/storage";
import { createApp } from "./app.ts";

const port = Number(process.env.PORT) || 8084;
const storage = createStorageClientFromEnv();
const queue: ConsolidationQueueClient | undefined = process.env.DATABASE_URL
  ? createQueueClientFromEnv()
  : undefined;

const app = createApp({ storage, queue });

console.log(`Server is running on port ${port}`);

const server = serve({
  fetch: app.fetch,
  port,
  hostname: "0.0.0.0",
});

let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`Received ${signal}, shutting down server...`);
  await new Promise<void>((resolve) => server.close(() => resolve()));
  if (queue) {
    await queue.close().catch((error) => {
      console.error("Error closing PostgreSQL queue pool:", error);
    });
  }
  process.exit(0);
}

process.on("SIGINT", () => {
  void shutdown("SIGINT");
});

process.on("SIGTERM", () => {
  void shutdown("SIGTERM");
});
