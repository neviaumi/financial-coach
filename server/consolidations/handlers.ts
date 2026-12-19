import type { Context } from "hono";
import { getCalendarMonthPeriod } from "@app/bank-statement/date";
import {
  InvalidYearMonthCodeError,
  isYearMonthCode,
  resolveConsolidationYearMonth,
} from "@app/bank-statement/year-month-code";
import {
  ActiveConsolidationJobError,
  createQueueClientFromEnv,
  type ConsolidationQueueClient,
} from "@app/lib/queue";
import { factory } from "../app-factory.ts";

interface TriggerRequestBody {
  yearMonth?: string | null;
}

function parseJobId(rawId: string | undefined): number {
  if (!rawId || !/^[1-9]\d*$/.test(rawId)) {
    throw new Error(`Invalid consolidation job id: ${rawId ?? ""}`);
  }
  const parsed = Number(rawId);
  if (!Number.isSafeInteger(parsed)) {
    throw new Error(`Invalid consolidation job id: ${rawId}`);
  }
  return parsed;
}

function parseLimit(rawLimit: string | undefined): number {
  if (rawLimit === undefined || rawLimit === "") {
    return 20;
  }
  if (!/^[1-9]\d*$/.test(rawLimit)) {
    throw new Error(`Invalid limit: ${rawLimit}. Expected integer between 1 and 100.`);
  }
  const parsed = Number(rawLimit);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > 100) {
    throw new Error(`Invalid limit: ${rawLimit}. Expected integer between 1 and 100.`);
  }
  return parsed;
}

async function readOptionalTriggerBody(c: Context): Promise<TriggerRequestBody> {
  const rawBody = await c.req.text();
  if (rawBody.trim() === "") {
    return {};
  }
  const parsed: unknown = JSON.parse(rawBody);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("Request body must be a JSON object.");
  }
  return parsed as TriggerRequestBody;
}

export function createConsolidationsApp(injectedQueue?: ConsolidationQueueClient) {
  let lazyQueue: ConsolidationQueueClient | undefined = injectedQueue;

  function getQueue(): ConsolidationQueueClient {
    if (!lazyQueue) {
      lazyQueue = createQueueClientFromEnv();
    }
    return lazyQueue;
  }

  const app = factory.createApp();

  app
    .post("/", async (c: Context) => {
      let body: TriggerRequestBody;
      try {
        body = await readOptionalTriggerBody(c);
      } catch (error) {
        return c.json(
          {
            error: `Invalid JSON request body: ${error instanceof Error ? error.message : String(error)}`,
          },
          400,
        );
      }

      let yearMonth: ReturnType<typeof resolveConsolidationYearMonth>;
      try {
        yearMonth = resolveConsolidationYearMonth(body.yearMonth);
      } catch (error) {
        if (error instanceof InvalidYearMonthCodeError) {
          return c.json({ error: error.message }, 400);
        }
        return c.json({ error: String(error) }, 400);
      }

      const period = getCalendarMonthPeriod(yearMonth);

      try {
        const job = await getQueue().enqueueConsolidation({
          yearMonth,
          period,
          requestedBy: "http-api",
        });
        return c.json(job, 202);
      } catch (error) {
        if (error instanceof ActiveConsolidationJobError) {
          const { activeJob } = error;
          return c.json(
            {
              error: error.message,
              activeJob: {
                id: activeJob.id,
                yearMonth: activeJob.yearMonth,
                status: activeJob.status,
                createdAt: activeJob.createdAt,
                updatedAt: activeJob.updatedAt,
              },
            },
            409,
          );
        }
        console.error("Failed to enqueue consolidation job:", error);
        return c.json({ error: "Job queue service is currently unavailable." }, 503);
      }
    })
    .get("/", async (c: Context) => {
      const yearMonthParam = c.req.query("yearMonth");
      if (
        yearMonthParam !== undefined &&
        yearMonthParam !== "" &&
        !isYearMonthCode(yearMonthParam)
      ) {
        return c.json(
          {
            error: `Invalid yearMonth: ${yearMonthParam}. Expected format YYYY-MM, for example: 2026-10.`,
          },
          400,
        );
      }

      let limit: number;
      try {
        limit = parseLimit(c.req.query("limit"));
      } catch (error) {
        return c.json({ error: error instanceof Error ? error.message : String(error) }, 400);
      }

      try {
        const jobs = await getQueue().listJobs({
          yearMonth: yearMonthParam || undefined,
          limit,
        });
        return c.json({ jobs });
      } catch (error) {
        console.error("Failed to list consolidation jobs:", error);
        return c.json({ error: "Job queue service is currently unavailable." }, 503);
      }
    })
    .get("/:id", async (c: Context) => {
      let id: number;
      try {
        id = parseJobId(c.req.param("id"));
      } catch (error) {
        return c.json({ error: error instanceof Error ? error.message : String(error) }, 400);
      }

      try {
        const job = await getQueue().getJobById(id);
        if (!job) {
          return c.json({ error: `Consolidation job ${id} not found.` }, 404);
        }
        return c.json(job);
      } catch (error) {
        console.error(`Failed to load consolidation job ${id}:`, error);
        return c.json({ error: "Job queue service is currently unavailable." }, 503);
      }
    });

  return app;
}

export default createConsolidationsApp();
