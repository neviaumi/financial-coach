import pg from "pg";

const { Client, Pool } = pg;

export const CONSOLIDATION_QUEUE_NAME = "financial_coach_consolidate";

export type ConsolidationJobStatus = "PENDING" | "IN_PROGRESS" | "DONE" | "FAILED";

export interface ConsolidationJobPayload {
  yearMonth: string;
  period: {
    start: string;
    end: string;
  };
  requestedBy: string;
}

export interface ConsolidationJob {
  id: number;
  yearMonth: string;
  period: {
    start: string;
    end: string;
  };
  status: ConsolidationJobStatus;
  attemptCount: number;
  publishedAt: string;
  createdAt: string;
  updatedAt: string;
  lastError: string | null;
}

export interface QueuePendingNotification {
  id: number;
  queue_name: string;
  status: ConsolidationJobStatus;
  attempt_count: number;
  published_at: string;
}

export interface QueueRow {
  id: string | number;
  queue_name: string;
  payload: ConsolidationJobPayload;
  status: ConsolidationJobStatus;
  attempt_count: number;
  published_at: Date | string;
  worker_id: string | null;
  last_error: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

export interface ConsolidationQueueClientOptions {
  connectionString: string;
  queueName?: string;
}

export class ActiveConsolidationJobError extends Error {
  readonly activeJob: ConsolidationJob;

  constructor(activeJob: ConsolidationJob) {
    super(`A consolidation job for ${activeJob.yearMonth} is already active.`);
    this.name = "ActiveConsolidationJobError";
    this.activeJob = activeJob;
  }
}

function toIsoString(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export function mapQueueRowToJob(row: QueueRow): ConsolidationJob {
  return {
    id: Number(row.id),
    yearMonth: row.payload.yearMonth,
    period: {
      start: row.payload.period.start,
      end: row.payload.period.end,
    },
    status: row.status,
    attemptCount: row.attempt_count,
    publishedAt: toIsoString(row.published_at),
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
    lastError: row.last_error,
  };
}

export class ConsolidationQueueClient {
  readonly queueName: string;
  private readonly connectionString: string;
  private readonly pool: pg.Pool;

  constructor(options: ConsolidationQueueClientOptions) {
    this.connectionString = options.connectionString;
    this.queueName = options.queueName ?? CONSOLIDATION_QUEUE_NAME;
    this.pool = new Pool({ connectionString: this.connectionString });
  }

  async query<T extends pg.QueryResultRow = pg.QueryResultRow>(
    text: string,
    values?: unknown[],
  ): Promise<pg.QueryResult<T>> {
    return this.pool.query<T>(text, values);
  }

  async enqueueConsolidation(payload: ConsolidationJobPayload): Promise<ConsolidationJob> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const lockKey = `${this.queueName}:${payload.yearMonth}`;
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [lockKey]);

      const activeResult = await client.query<QueueRow>(
        `SELECT * FROM queue.messages
         WHERE queue_name = $1
           AND payload->>'yearMonth' = $2
           AND status IN ('PENDING', 'IN_PROGRESS')
         ORDER BY created_at DESC, id DESC
         LIMIT 1`,
        [this.queueName, payload.yearMonth],
      );
      if (activeResult.rows.length > 0) {
        await client.query("ROLLBACK");
        throw new ActiveConsolidationJobError(mapQueueRowToJob(activeResult.rows[0]));
      }

      const insertResult = await client.query<QueueRow>(
        `INSERT INTO queue.messages (queue_name, payload)
         VALUES ($1, $2::jsonb)
         RETURNING *`,
        [this.queueName, JSON.stringify(payload)],
      );
      await client.query("COMMIT");
      return mapQueueRowToJob(insertResult.rows[0]);
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async getJobById(id: number): Promise<ConsolidationJob | null> {
    const result = await this.pool.query<QueueRow>(
      `SELECT * FROM queue.messages
       WHERE id = $1 AND queue_name = $2`,
      [id, this.queueName],
    );
    if (result.rows.length === 0) {
      return null;
    }
    return mapQueueRowToJob(result.rows[0]);
  }

  async listJobs(
    options: { yearMonth?: string; limit?: number } = {},
  ): Promise<ConsolidationJob[]> {
    const limit = Math.min(Math.max(options.limit ?? 20, 1), 100);
    if (options.yearMonth) {
      const result = await this.pool.query<QueueRow>(
        `SELECT * FROM queue.messages
         WHERE queue_name = $1 AND payload->>'yearMonth' = $2
         ORDER BY created_at DESC, id DESC
         LIMIT $3`,
        [this.queueName, options.yearMonth, limit],
      );
      return result.rows.map(mapQueueRowToJob);
    }

    const result = await this.pool.query<QueueRow>(
      `SELECT * FROM queue.messages
       WHERE queue_name = $1
       ORDER BY created_at DESC, id DESC
       LIMIT $2`,
      [this.queueName, limit],
    );
    return result.rows.map(mapQueueRowToJob);
  }

  async claimNextJob(workerId: string): Promise<ConsolidationJob | null> {
    const result = await this.pool.query<QueueRow>(
      `UPDATE queue.messages
       SET status = 'IN_PROGRESS', worker_id = $1
       WHERE id = (
         SELECT id FROM queue.messages
         WHERE queue_name = $2 AND status = 'PENDING'
         ORDER BY published_at ASC, id ASC
         FOR UPDATE SKIP LOCKED
         LIMIT 1
       )
       RETURNING *`,
      [workerId, this.queueName],
    );
    if (result.rows.length === 0) {
      return null;
    }
    return mapQueueRowToJob(result.rows[0]);
  }

  async markDone(id: number): Promise<ConsolidationJob | null> {
    const result = await this.pool.query<QueueRow>(
      `UPDATE queue.messages
       SET status = 'DONE', last_error = NULL
       WHERE id = $1 AND queue_name = $2
       RETURNING *`,
      [id, this.queueName],
    );
    if (result.rows.length === 0) {
      return null;
    }
    return mapQueueRowToJob(result.rows[0]);
  }

  async markFailed(id: number, errorMessage: string): Promise<ConsolidationJob | null> {
    const result = await this.pool.query<QueueRow>(
      `UPDATE queue.messages
       SET status = 'FAILED', last_error = $3
       WHERE id = $1 AND queue_name = $2
       RETURNING *`,
      [id, this.queueName, errorMessage],
    );
    if (result.rows.length === 0) {
      return null;
    }
    return mapQueueRowToJob(result.rows[0]);
  }

  async listenForPending(
    onNotification: (notification: QueuePendingNotification) => void,
    onDisconnect?: (error: Error) => void,
  ): Promise<() => Promise<void>> {
    const listener = new Client({ connectionString: this.connectionString });
    let closedByCaller = false;

    listener.on("notification", (message) => {
      if (message.channel !== "queue_pending" || !message.payload) {
        return;
      }
      try {
        const parsed = JSON.parse(message.payload) as QueuePendingNotification;
        onNotification(parsed);
      } catch {
        // Ignore malformed notifications from unrelated channels
      }
    });

    listener.on("error", (error) => {
      if (!closedByCaller && onDisconnect) {
        onDisconnect(error);
      }
    });

    listener.on("end", () => {
      if (!closedByCaller && onDisconnect) {
        onDisconnect(new Error("PostgreSQL LISTEN connection closed unexpectedly."));
      }
    });

    await listener.connect();
    await listener.query("LISTEN queue_pending");

    return async () => {
      closedByCaller = true;
      await listener.query("UNLISTEN queue_pending").catch(() => undefined);
      await listener.end().catch(() => undefined);
    };
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

export function createQueueClientFromEnv(): ConsolidationQueueClient {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL environment variable is required for ConsolidationQueueClient.");
  }
  return new ConsolidationQueueClient({
    connectionString,
    queueName: process.env.CONSOLIDATION_QUEUE_NAME ?? CONSOLIDATION_QUEUE_NAME,
  });
}
