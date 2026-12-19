export const openApiDocument = {
  openapi: "3.1.0",
  info: {
    title: "Financial Coach API",
    version: "1.0.0",
    description:
      "Event-driven monthly bank statement consolidation and reporting API backed by shared PostgreSQL job queuing and shared local file storage.",
  },
  servers: [
    {
      url: "https://finance.home.handy-david.dev",
      description: "Homelab Traefik HTTPS",
    },
    {
      url: "http://localhost:8084",
      description: "Local development server",
    },
  ],
  tags: [
    {
      name: "consolidations",
      description: "Trigger and monitor asynchronous monthly statement consolidation jobs.",
    },
    {
      name: "statements",
      description: "Retrieve consolidated monthly statements in JSON, CSV, and PDF formats.",
    },
  ],
  paths: {
    "/api/consolidations": {
      post: {
        tags: ["consolidations"],
        summary: "Trigger monthly statement consolidation",
        description:
          "Enqueues a durable consolidation request for an optional target calendar month (YYYY-MM). When omitted, defaults to the previous calendar month.",
        requestBody: {
          required: false,
          content: {
            "application/json": {
              schema: {
                $ref: "#/components/schemas/TriggerConsolidationRequest",
              },
              example: { yearMonth: "2026-10" },
            },
          },
        },
        responses: {
          "202": {
            description: "Consolidation job enqueued and queued as PENDING.",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ConsolidationJob" },
              },
            },
          },
          "400": {
            description: "Malformed JSON body, invalid yearMonth format, or future month.",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ErrorResponse" },
              },
            },
          },
          "409": {
            description: "An active (PENDING or IN_PROGRESS) job already exists for the month.",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ActiveJobConflict" },
              },
            },
          },
          "503": {
            description: "Shared job queue database is unavailable.",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ErrorResponse" },
              },
            },
          },
        },
      },
      get: {
        tags: ["consolidations"],
        summary: "List recent consolidation jobs",
        parameters: [
          {
            name: "yearMonth",
            in: "query",
            required: false,
            description: "Filter jobs by target calendar month (YYYY-MM).",
            schema: { type: "string", pattern: "^\\d{4}-(0[1-9]|1[0-2])$" },
          },
          {
            name: "limit",
            in: "query",
            required: false,
            description: "Maximum jobs to return (1-100, default 20).",
            schema: { type: "integer", minimum: 1, maximum: 100, default: 20 },
          },
        ],
        responses: {
          "200": {
            description: "List of recent consolidation jobs, newest first.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["jobs"],
                  properties: {
                    jobs: {
                      type: "array",
                      items: { $ref: "#/components/schemas/ConsolidationJob" },
                    },
                  },
                },
              },
            },
          },
          "400": {
            description: "Invalid yearMonth or limit query parameter.",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ErrorResponse" },
              },
            },
          },
          "503": {
            description: "Shared job queue database is unavailable.",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ErrorResponse" },
              },
            },
          },
        },
      },
    },
    "/api/consolidations/{id}": {
      get: {
        tags: ["consolidations"],
        summary: "Get consolidation job status",
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            description: "Positive integer consolidation job identifier.",
            schema: { type: "integer", minimum: 1 },
          },
        ],
        responses: {
          "200": {
            description: "Current consolidation job status and metadata.",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ConsolidationJob" },
              },
            },
          },
          "400": {
            description: "Invalid job id.",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ErrorResponse" },
              },
            },
          },
          "404": {
            description: "Consolidation job not found.",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ErrorResponse" },
              },
            },
          },
          "503": {
            description: "Shared job queue database is unavailable.",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ErrorResponse" },
              },
            },
          },
        },
      },
    },
    "/api/statements": {
      get: {
        tags: ["statements"],
        summary: "List available consolidated monthly statements",
        description:
          "Discovers all viewable consolidated monthly statement JSON files in shared local file storage and returns deduplicated numeric year/month periods ordered newest-first.",
        responses: {
          "200": {
            description: "Newest-first list of available consolidated monthly statement periods.",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/StatementListResponse" },
              },
            },
          },
          "502": {
            description: "Upstream shared storage network error.",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ErrorResponse" },
              },
            },
          },
        },
      },
    },
    "/api/statements/{yearMonthCode}.json": {
      get: {
        tags: ["statements"],
        summary: "Get consolidated monthly statement JSON",
        parameters: [
          {
            name: "yearMonthCode",
            in: "path",
            required: true,
            description: "Target calendar month in YYYY-MM format.",
            schema: { type: "string", pattern: "^\\d{4}-(0[1-9]|1[0-2])$", example: "2026-10" },
          },
        ],
        responses: {
          "200": {
            description: "Consolidated monthly statement JSON from shared local file storage.",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/Statement" },
              },
            },
          },
          "400": {
            description: "Invalid yearMonthCode.",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ErrorResponse" },
              },
            },
          },
          "404": {
            description: "Consolidated statement not found in storage.",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ErrorResponse" },
              },
            },
          },
          "502": {
            description: "Upstream shared storage network error.",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ErrorResponse" },
              },
            },
          },
        },
      },
    },
    "/api/statements/{yearMonthCode}.csv": {
      get: {
        tags: ["statements"],
        summary: "Export consolidated monthly statement CSV",
        parameters: [
          {
            name: "yearMonthCode",
            in: "path",
            required: true,
            description: "Target calendar month in YYYY-MM format.",
            schema: { type: "string", pattern: "^\\d{4}-(0[1-9]|1[0-2])$", example: "2026-10" },
          },
        ],
        responses: {
          "200": {
            description: "UTF-8 BOM CSV export of monthly transactions.",
            content: {
              "text/csv": {
                schema: { type: "string" },
              },
            },
          },
          "400": {
            description: "Invalid yearMonthCode.",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ErrorResponse" },
              },
            },
          },
          "404": {
            description: "Consolidated statement not found in storage.",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ErrorResponse" },
              },
            },
          },
          "502": {
            description: "Upstream shared storage network error.",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ErrorResponse" },
              },
            },
          },
        },
      },
    },
    "/api/statements/{yearMonthCode}.pdf": {
      get: {
        tags: ["statements"],
        summary: "Get printable consolidated monthly statement PDF",
        parameters: [
          {
            name: "yearMonthCode",
            in: "path",
            required: true,
            description: "Target calendar month in YYYY-MM format.",
            schema: { type: "string", pattern: "^\\d{4}-(0[1-9]|1[0-2])$", example: "2026-10" },
          },
        ],
        responses: {
          "200": {
            description: "Inline printable summary PDF from shared local file storage.",
            content: {
              "application/pdf": {
                schema: { type: "string", format: "binary" },
              },
            },
          },
          "400": {
            description: "Invalid yearMonthCode.",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ErrorResponse" },
              },
            },
          },
          "404": {
            description: "Consolidated statement PDF not found in storage.",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ErrorResponse" },
              },
            },
          },
          "502": {
            description: "Upstream shared storage network error.",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ErrorResponse" },
              },
            },
          },
        },
      },
    },
  },
  components: {
    schemas: {
      TriggerConsolidationRequest: {
        type: "object",
        properties: {
          yearMonth: {
            type: ["string", "null"],
            pattern: "^\\d{4}-(0[1-9]|1[0-2])$",
            description:
              "Optional target calendar month (e.g., 2026-10 covers 2026-10-01 to 2026-10-31). Defaults to previous calendar month when omitted.",
          },
        },
      },
      DatePeriod: {
        type: "object",
        required: ["start", "end"],
        properties: {
          start: { type: "string", format: "date", example: "2026-10-01" },
          end: { type: "string", format: "date", example: "2026-10-31" },
        },
      },
      ConsolidationJob: {
        type: "object",
        required: [
          "id",
          "yearMonth",
          "period",
          "status",
          "attemptCount",
          "publishedAt",
          "createdAt",
          "updatedAt",
          "lastError",
        ],
        properties: {
          id: { type: "integer", example: 42 },
          yearMonth: { type: "string", pattern: "^\\d{4}-(0[1-9]|1[0-2])$", example: "2026-10" },
          period: { $ref: "#/components/schemas/DatePeriod" },
          status: {
            type: "string",
            enum: ["PENDING", "IN_PROGRESS", "DONE", "FAILED"],
          },
          attemptCount: { type: "integer", minimum: 0, example: 0 },
          publishedAt: { type: "string", format: "date-time" },
          createdAt: { type: "string", format: "date-time" },
          updatedAt: { type: "string", format: "date-time" },
          lastError: { type: ["string", "null"] },
        },
      },
      ActiveJobConflict: {
        type: "object",
        required: ["error", "activeJob"],
        properties: {
          error: { type: "string" },
          activeJob: {
            type: "object",
            required: ["id", "yearMonth", "status", "createdAt", "updatedAt"],
            properties: {
              id: { type: "integer", example: 42 },
              yearMonth: { type: "string", example: "2026-10" },
              status: { type: "string", enum: ["PENDING", "IN_PROGRESS"] },
              createdAt: { type: "string", format: "date-time" },
              updatedAt: { type: "string", format: "date-time" },
            },
          },
        },
      },
      ErrorResponse: {
        type: "object",
        required: ["error"],
        properties: {
          error: { type: "string" },
        },
      },
      StatementPeriodEntry: {
        type: "object",
        required: ["year", "month"],
        properties: {
          year: { type: "integer", minimum: 1000, maximum: 9999, example: 2026 },
          month: { type: "integer", minimum: 1, maximum: 12, example: 10 },
        },
      },
      StatementListResponse: {
        type: "object",
        required: ["data"],
        properties: {
          data: {
            type: "array",
            items: { $ref: "#/components/schemas/StatementPeriodEntry" },
          },
        },
      },
      Amount: {
        type: "object",
        required: ["amount", "currency"],
        properties: {
          amount: { type: "string", example: "-25.00" },
          currency: { type: "string", example: "GBP" },
        },
      },
      ReviewComment: {
        type: "object",
        required: ["plain", "html"],
        properties: {
          plain: { type: "string" },
          html: { type: "string" },
        },
      },
      Statement: {
        type: "object",
        required: ["period", "balance", "transactions"],
        properties: {
          period: { $ref: "#/components/schemas/DatePeriod" },
          balance: {
            type: "object",
            required: ["referenceDate", "amount"],
            properties: {
              referenceDate: { type: "string", format: "date" },
              amount: { $ref: "#/components/schemas/Amount" },
            },
          },
          aiReview: {
            type: "object",
            properties: {
              insightSummary: { $ref: "#/components/schemas/ReviewComment" },
              analysisRationale: {
                type: "array",
                items: { $ref: "#/components/schemas/ReviewComment" },
              },
              actionPlan: {
                type: "array",
                items: { $ref: "#/components/schemas/ReviewComment" },
              },
            },
          },
          transactions: {
            type: "array",
            items: {
              type: "object",
              required: [
                "bookingDate",
                "bookingDateTime",
                "transactionAmount",
                "remittanceInformationUnstructured",
                "internalTransactionId",
                "institution",
                "source",
                "to",
              ],
              properties: {
                bookingDate: { type: "string", format: "date" },
                valueDate: { type: "string", format: "date" },
                bookingDateTime: { type: "string", format: "date-time" },
                valueDateTime: { type: "string", format: "date-time" },
                transactionAmount: { $ref: "#/components/schemas/Amount" },
                creditorName: { type: "string" },
                remittanceInformationUnstructured: { type: "string" },
                merchantCategoryCode: { type: "string" },
                internalTransactionId: { type: "string" },
                institution: {
                  type: "object",
                  required: ["bankName", "accountNumber", "accountType"],
                  properties: {
                    bankName: { type: "string" },
                    accountNumber: { type: "string" },
                    accountType: { type: "string" },
                    softCode: { type: "string" },
                  },
                },
                source: { type: "string" },
                to: { type: "string" },
              },
            },
          },
        },
      },
    },
  },
} as const;
