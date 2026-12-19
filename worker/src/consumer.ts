import { DEFAULT_MAX_RETRIES, DEFAULT_MAX_WAIT_MS, calculateBackoffDelayMs } from "@app/lib/fetch";
import type { ConsolidationJob, ConsolidationQueueClient } from "@app/lib/queue";

export interface ConsolidationConsumerOptions {
  queue: ConsolidationQueueClient;
  workerId: string;
  processJob: (job: ConsolidationJob) => Promise<void>;
  fallbackPollMs?: number;
}

function sleep(delayMs: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, delayMs));
}

export class ConsolidationConsumer {
  private readonly queue: ConsolidationQueueClient;
  private readonly workerId: string;
  private readonly processJob: (job: ConsolidationJob) => Promise<void>;
  private readonly fallbackPollMs: number;
  private running = false;
  private draining = false;
  private drainRequested = false;
  private pollTimer: ReturnType<typeof setInterval> | undefined;
  private unsubscribe: (() => Promise<void>) | undefined;

  constructor(options: ConsolidationConsumerOptions) {
    this.queue = options.queue;
    this.workerId = options.workerId;
    this.processJob = options.processJob;
    this.fallbackPollMs = options.fallbackPollMs ?? 30_000;
  }

  async drainPending(): Promise<void> {
    if (this.draining) {
      this.drainRequested = true;
      return;
    }

    this.draining = true;
    try {
      do {
        this.drainRequested = false;
        while (true) {
          const job = await this.queue.claimNextJob(this.workerId);
          if (!job) break;
          await this.executeJob(job);
        }
      } while (this.drainRequested);
    } finally {
      this.draining = false;
    }
  }

  private async executeJob(job: ConsolidationJob): Promise<void> {
    try {
      await this.processJob(job);
      await this.queue.markDone(job.id);
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      console.error(`Consolidation job ${job.id} (${job.yearMonth}) failed:`, errorMessage);
      await this.queue.markFailed(job.id, errorMessage);
    }
  }

  private async connectListenerWithBackoff(): Promise<void> {
    for (let attempt = 1; attempt <= DEFAULT_MAX_RETRIES + 1 && this.running; attempt += 1) {
      try {
        this.unsubscribe = await this.queue.listenForPending(
          (notification) => {
            if (notification.queue_name === this.queue.queueName) {
              void this.drainPending();
            }
          },
          (error) => {
            console.error("PostgreSQL LISTEN disconnected:", error.message);
            if (this.running) {
              void this.reconnectListener();
            }
          },
        );
        return;
      } catch (error) {
        if (!this.running) return;
        const message = error instanceof Error ? error.message : String(error);
        if (attempt > DEFAULT_MAX_RETRIES) {
          console.error(
            `A network error occurred while connecting LISTEN queue_pending after ${attempt} attempts (${message}). Continuing with fallback polling.`,
          );
          return;
        }
        const delayMs = calculateBackoffDelayMs(attempt, 1_000, DEFAULT_MAX_WAIT_MS);
        console.warn(
          `LISTEN connect attempt ${attempt} failed (${message}); retrying in ${delayMs}ms`,
        );
        await sleep(delayMs);
      }
    }
  }

  private async reconnectListener(): Promise<void> {
    if (this.unsubscribe) {
      const prev = this.unsubscribe;
      this.unsubscribe = undefined;
      await prev().catch(() => undefined);
    }
    await this.connectListenerWithBackoff();
    if (this.running) {
      await this.drainPending();
    }
  }

  async start(): Promise<void> {
    if (this.running) return;
    this.running = true;

    await this.connectListenerWithBackoff();
    this.pollTimer = setInterval(() => {
      if (this.running) {
        void this.drainPending();
      }
    }, this.fallbackPollMs);

    await this.drainPending();
  }

  async stop(): Promise<void> {
    this.running = false;
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = undefined;
    }
    if (this.unsubscribe) {
      const unsubscribe = this.unsubscribe;
      this.unsubscribe = undefined;
      await unsubscribe().catch(() => undefined);
    }
  }
}
