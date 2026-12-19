import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { ConsolidationQueueClient, type ConsolidationJob } from "@app/lib/queue";
import { getPreviousYearMonthCode } from "@app/bank-statement/year-month-code";
import { createConsolidationsApp } from "./handlers.ts";

const databaseUrl = process.env.DATABASE_URL;

describe.skipIf(!databaseUrl)("/api/consolidations handlers (PostgreSQL integration)", () => {
  const testQueueName = `test_fc_http_${randomUUID().replaceAll("-", "")}`;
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

  it("enqueues explicit month, defaults omitted month, rejects invalid/future, and handles 409 duplicates & re-runs", async () => {
    const app = createConsolidationsApp(queue);

    const explicitRes = await app.request("/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ yearMonth: "2026-10" }),
    });
    expect(explicitRes.status).toBe(202);
    const created = (await explicitRes.json()) as ConsolidationJob;
    expect(created.yearMonth).toBe("2026-10");
    expect(created.period).toEqual({ start: "2026-10-01", end: "2026-10-31" });
    expect(created.status).toBe("PENDING");

    const duplicateRes = await app.request("/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ yearMonth: "2026-10" }),
    });
    expect(duplicateRes.status).toBe(409);
    const conflictBody = (await duplicateRes.json()) as {
      error: string;
      activeJob: { id: number; yearMonth: string; status: string };
    };
    expect(conflictBody.activeJob.id).toBe(created.id);
    expect(conflictBody.activeJob.status).toBe("PENDING");

    const defaultRes = await app.request("/", { method: "POST" });
    expect(defaultRes.status).toBe(202);
    const defaultJob = (await defaultRes.json()) as ConsolidationJob;
    expect(defaultJob.yearMonth).toBe(getPreviousYearMonthCode());

    const invalidRes = await app.request("/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ yearMonth: "2026-13" }),
    });
    expect(invalidRes.status).toBe(400);

    const malformedJsonRes = await app.request("/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{not-json",
    });
    expect(malformedJsonRes.status).toBe(400);

    const futureRes = await app.request("/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ yearMonth: "2099-01" }),
    });
    expect(futureRes.status).toBe(400);

    await queue.markDone(created.id);
    const rerunRes = await app.request("/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ yearMonth: "2026-10" }),
    });
    expect(rerunRes.status).toBe(202);
    const rerunJob = (await rerunRes.json()) as ConsolidationJob;
    expect(rerunJob.id).not.toBe(created.id);

    const getRes = await app.request(`/${created.id}`);
    expect(getRes.status).toBe(200);
    const fetched = (await getRes.json()) as ConsolidationJob;
    expect(fetched.status).toBe("DONE");

    expect((await app.request("/not-a-number")).status).toBe(400);
    expect((await app.request("/999999999")).status).toBe(404);

    const listRes = await app.request("/?yearMonth=2026-10&limit=5");
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as { jobs: ConsolidationJob[] };
    expect(listBody.jobs.map((j) => j.id)).toEqual([rerunJob.id, created.id]);

    expect((await app.request("/?yearMonth=invalid")).status).toBe(400);
    expect((await app.request("/?limit=0")).status).toBe(400);
    expect((await app.request("/?limit=500")).status).toBe(400);
  });
});
