import { swaggerUI } from "@hono/swagger-ui";
import { factory } from "../app-factory.ts";
import { openApiDocument } from "./openapi.ts";

export function createDocsApp() {
  const app = factory.createApp();

  app.get("/openapi.json", (c) => c.json(openApiDocument));
  app.get("/docs", swaggerUI({ url: "/api/openapi.json" }));

  return app;
}

export default createDocsApp();
