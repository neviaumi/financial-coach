import { fetchWithRetry, verifyResponse, type RetryOptions } from "./fetch.ts";

export interface StorageFileItem {
  path: string;
  blob_url: string;
  size: number;
  content_type: string;
}

export interface StorageSearchResult {
  prefixes: string[];
  files: StorageFileItem[];
}

export interface StorageClientOptions {
  baseUrl: string;
  statementsPrefix?: string;
  retryOptions?: RetryOptions;
}

export class StorageNotFoundError extends Error {
  readonly path: string;

  constructor(path: string) {
    super(`File not found in storage: ${path}`);
    this.name = "StorageNotFoundError";
    this.path = path;
  }
}

export function encodeStoragePath(relativePath: string): string {
  return relativePath
    .replace(/^\/+/, "")
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}

export class StorageClient {
  readonly baseUrl: string;
  readonly statementsPrefix: string;
  private readonly retryOptions: RetryOptions;

  constructor(options: StorageClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.statementsPrefix = (options.statementsPrefix ?? "expense/Statements").replace(
      /^\/+|\/+$/g,
      "",
    );
    this.retryOptions = options.retryOptions ?? {};
  }

  resolveStatementPath(relativeSubPath: string): string {
    const trimmed = relativeSubPath.replace(/^\/+/, "");
    return `${this.statementsPrefix}/${trimmed}`;
  }

  async searchFiles(prefix: string, recursive: boolean = true): Promise<StorageSearchResult> {
    const query = new URLSearchParams({
      prefix,
      recursive: recursive ? "true" : "false",
    });
    const url = `${this.baseUrl}/search?${query.toString()}`;
    const response = await fetchWithRetry(url, { method: "GET" }, this.retryOptions);
    await verifyResponse(response);
    return (await response.json()) as StorageSearchResult;
  }

  async getFile(relativePath: string): Promise<Buffer> {
    const url = `${this.baseUrl}/${encodeStoragePath(relativePath)}`;
    const response = await fetchWithRetry(url, { method: "GET" }, this.retryOptions);
    if (response.status === 404) {
      throw new StorageNotFoundError(relativePath);
    }
    await verifyResponse(response);
    const arrayBuffer = await response.arrayBuffer();
    return Buffer.from(arrayBuffer);
  }

  async getJson<T>(relativePath: string): Promise<T> {
    const content = await this.getFile(relativePath);
    return JSON.parse(content.toString("utf8")) as T;
  }

  async putFile(
    relativePath: string,
    body: Buffer | Uint8Array | string,
    contentType: string,
  ): Promise<{ path: string; size: number }> {
    const url = `${this.baseUrl}/${encodeStoragePath(relativePath)}`;
    const payload = typeof body === "string" ? body : Buffer.from(body);
    const response = await fetchWithRetry(
      url,
      {
        method: "PUT",
        headers: { "Content-Type": contentType },
        body: payload,
      },
      this.retryOptions,
    );
    await verifyResponse(response);
    return (await response.json()) as { path: string; size: number };
  }
}

export function createStorageClientFromEnv(): StorageClient {
  return new StorageClient({
    baseUrl: process.env.STORAGE_API_URL ?? "http://127.0.0.1:8000",
    statementsPrefix: process.env.STORAGE_STATEMENTS_PREFIX ?? "expense/Statements",
  });
}
