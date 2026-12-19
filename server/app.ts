import type { ConsolidationQueueClient } from "@app/lib/queue";
import type { StorageClient } from "@app/lib/storage";
import { factory } from "./app-factory.ts";
import { createConsolidationsApp } from "./consolidations/handlers.ts";
import { createDocsApp } from "./docs/handlers.ts";
import { createStatementsApp } from "./statements/handlers.ts";

export interface ServerDependencies {
  storage?: StorageClient;
  queue?: ConsolidationQueueClient;
}

export function createApp(deps: ServerDependencies = {}) {
  const app = factory.createApp();
  app.route("/api", createDocsApp());
  app.route("/api/statements/", createStatementsApp(deps.storage));
  app.route("/api/consolidations", createConsolidationsApp(deps.queue));
  return app;
}

export default createApp();
