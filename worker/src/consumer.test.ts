import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { ConsolidationQueueClient } from "@app/lib/queue";
import { ConsolidationConsumer } from "./consumer.ts";

const databaseUrl = process.env.DATABASE_URL;

describe.skipIf(!databaseUrl)("ConsolidationConsumer (PostgreSQL integration)", () => {
  const testQueueName = `test_fc_worker_${randomUUID().replaceAll("-", "")}`;
  let queue: ConsolidationQueueClient;

  beforeAll(() => {
    queue = new ConsolidationQueueClient({
      connectionString: databaseUrl!,
      queueName: testQueueName,
    });
  });

  afterEach(async () => {
    await queue.query("DELETE FROM queue.messages WHERE queue_name = $1", [testQueueName]);
  });

  afterAll(async () => {
    await queue.query("DELETE FROM queue.messages WHERE queue_name = $1", [testQueueName]);
    await queue.close();
  });

  it("marks failing jobs FAILED with last_error and keeps draining subsequent jobs to DONE", async () => {
    const processedMonths: string[] = [];
    const consumer = new ConsolidationConsumer({
      queue,
      workerId: "worker-integration-test",
      processJob: async (job) => {
        processedMonths.push(job.yearMonth);
        if (job.yearMonth === "2020-01") {
          throw new Error("No raw statements uploaded for 2020-01");
        }
      },
      fallbackPollMs: 5_000,
    });

    const failingJob = await queue.enqueueConsolidation({
      yearMonth: "2020-01",
      period: { start: "2020-01-01", end: "2020-01-31" },
      requestedBy: "http-api",
    });
    const succeedingJob = await queue.enqueueConsolidation({
      yearMonth: "2026-10",
      period: { start: "2026-10-01", end: "2026-10-31" },
      requestedBy: "http-api",
    });

    await consumer.drainPending();

    expect(processedMonths).toEqual(["2020-01", "2026-10"]);

    const loadedFailed = await queue.getJobById(failingJob.id);
    expect(loadedFailed?.status).toBe("FAILED");
    expect(loadedFailed?.lastError).toBe("No raw statements uploaded for 2020-01");

    const loadedDone = await queue.getJobById(succeedingJob.id);
    expect(loadedDone?.status).toBe("DONE");
    expect(loadedDone?.lastError).toBeNull();
  });
});
