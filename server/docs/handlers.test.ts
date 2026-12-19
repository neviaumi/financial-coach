import { describe, expect, it } from "vitest";
import { createApp } from "../app.ts";

describe("Swagger UI and OpenAPI docs endpoints", () => {
  it("serves OpenAPI 3.1.0 specification at GET /api/openapi.json", async () => {
    const app = createApp();
    const res = await app.request("/api/openapi.json");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/json");

    const doc = (await res.json()) as {
      openapi: string;
      info: { title: string; version: string };
      paths: Record<string, Record<string, unknown>>;
      components: { schemas: Record<string, unknown> };
    };

    expect(doc.openapi).toBe("3.1.0");
    expect(doc.info.title).toBe("Financial Coach API");
    expect(doc.paths["/api/consolidations"]).toHaveProperty("post");
    expect(doc.paths["/api/consolidations"]).toHaveProperty("get");
    expect(doc.paths["/api/consolidations/{id}"]).toHaveProperty("get");
    expect(doc.paths["/api/statements"]).toHaveProperty("get");
    expect(doc.paths["/api/statements/{yearMonthCode}.json"]).toHaveProperty("get");
    expect(doc.paths["/api/statements/{yearMonthCode}.csv"]).toHaveProperty("get");
    expect(doc.paths["/api/statements/{yearMonthCode}.pdf"]).toHaveProperty("get");

    expect(doc.components.schemas).toHaveProperty("ConsolidationJob");
    expect(doc.components.schemas).toHaveProperty("ActiveJobConflict");
    expect(doc.components.schemas).toHaveProperty("ErrorResponse");
    expect(doc.components.schemas).toHaveProperty("Statement");
    expect(doc.components.schemas).toHaveProperty("StatementPeriodEntry");
    expect(doc.components.schemas).toHaveProperty("StatementListResponse");
  });

  it("serves interactive Swagger UI at GET /api/docs referencing /api/openapi.json", async () => {
    const app = createApp();
    const res = await app.request("/api/docs");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/html");

    const html = await res.text();
    expect(html.toLowerCase()).toContain("swagger-ui");
    expect(html).toContain("/api/openapi.json");
  });
});
