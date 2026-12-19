import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  ActiveConsolidationJobError,
  CONSOLIDATION_QUEUE_NAME,
  ConsolidationQueueClient,
  mapQueueRowToJob,
} from "./queue.ts";

describe("mapQueueRowToJob", () => {
  it("maps a queue.messages row into a typed ConsolidationJob", () => {
    const createdAt = new Date("2026-12-19T15:00:00.000Z");
    const job = mapQueueRowToJob({
      id: "42",
      queue_name: CONSOLIDATION_QUEUE_NAME,
      payload: {
        yearMonth: "2026-10",
        period: { start: "2026-10-01", end: "2026-10-31" },
        requestedBy: "http-api",
      },
      status: "PENDING",
      attempt_count: 0,
      published_at: createdAt,
      worker_id: null,
      last_error: null,
      created_at: createdAt,
      updated_at: createdAt,
    });

    expect(job).toEqual({
      id: 42,
      yearMonth: "2026-10",
      period: { start: "2026-10-01", end: "2026-10-31" },
      status: "PENDING",
      attemptCount: 0,
      publishedAt: createdAt.toISOString(),
      createdAt: createdAt.toISOString(),
      updatedAt: createdAt.toISOString(),
      lastError: null,
    });
  });
});

const databaseUrl = process.env.DATABASE_URL;

describe.skipIf(!databaseUrl)("ConsolidationQueueClient (PostgreSQL integration)", () => {
  const testQueueName = `test_fc_queue_${randomUUID().replaceAll("-", "")}`;
  let client: ConsolidationQueueClient;

  beforeAll(() => {
    client = new ConsolidationQueueClient({
      connectionString: databaseUrl!,
      queueName: testQueueName,
    });
  });

  afterEach(async () => {
    await client.query("DELETE FROM queue.messages WHERE queue_name = $1", [testQueueName]);
  });

  afterAll(async () => {
    await client.query("DELETE FROM queue.messages WHERE queue_name = $1", [testQueueName]);
    await client.close();
  });

  it("enqueues, prevents concurrent duplicates, notifies listeners, claims FIFO, and allows re-run after DONE/FAILED", async () => {
    const notifications: string[] = [];
    const unsubscribe = await client.listenForPending((payload) => {
      if (payload.queue_name === testQueueName) {
        notifications.push(String(payload.id));
      }
    });

    try {
      const results = await Promise.allSettled([
        client.enqueueConsolidation({
          yearMonth: "2026-10",
          period: { start: "2026-10-01", end: "2026-10-31" },
          requestedBy: "http-api",
        }),
        client.enqueueConsolidation({
          yearMonth: "2026-10",
          period: { start: "2026-10-01", end: "2026-10-31" },
          requestedBy: "http-api",
        }),
      ]);

      const fulfilled = results.filter((r) => r.status === "fulfilled");
      const rejected = results.filter((r) => r.status === "rejected");
      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect(rejected[0].reason).toBeInstanceOf(ActiveConsolidationJobError);

      const firstJob = fulfilled[0].value;
      expect(firstJob.status).toBe("PENDING");

      const secondMonth = await client.enqueueConsolidation({
        yearMonth: "2026-11",
        period: { start: "2026-11-01", end: "2026-11-30" },
        requestedBy: "http-api",
      });

      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(notifications.length).toBeGreaterThanOrEqual(2);

      const claimedFirst = await client.claimNextJob("worker-test-1");
      expect(claimedFirst?.id).toBe(firstJob.id);
      expect(claimedFirst?.status).toBe("IN_PROGRESS");
      expect(claimedFirst?.attemptCount).toBe(1);

      await client.markDone(firstJob.id);
      const loadedDone = await client.getJobById(firstJob.id);
      expect(loadedDone?.status).toBe("DONE");
      expect(loadedDone?.lastError).toBeNull();

      const rerunJob = await client.enqueueConsolidation({
        yearMonth: "2026-10",
        period: { start: "2026-10-01", end: "2026-10-31" },
        requestedBy: "http-api",
      });
      expect(rerunJob.id).not.toBe(firstJob.id);

      const claimedSecond = await client.claimNextJob("worker-test-1");
      expect(claimedSecond?.id).toBe(secondMonth.id);
      await client.markFailed(secondMonth.id, "No raw statements uploaded");

      const loadedFailed = await client.getJobById(secondMonth.id);
      expect(loadedFailed?.status).toBe("FAILED");
      expect(loadedFailed?.lastError).toBe("No raw statements uploaded");

      const listForOctober = await client.listJobs({ yearMonth: "2026-10", limit: 10 });
      expect(listForOctober.map((j) => j.id)).toEqual([rerunJob.id, firstJob.id]);
    } finally {
      await unsubscribe();
    }
  });
});
