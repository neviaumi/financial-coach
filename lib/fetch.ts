export const DEFAULT_MAX_RETRIES = 8;
export const DEFAULT_BASE_DELAY_MS = 1_000;
export const DEFAULT_MAX_WAIT_MS = 60_000;

export interface RetryOptions {
  maxRetries?: number;
  baseDelayMs?: number;
  maxWaitMs?: number;
}

class FetchResponseError extends Error {
  response: Response;
  body: string | undefined;
  constructor(message: string, resp: Response, body: typeof FetchResponseError.prototype.body) {
    super(message);
    this.name = "FetchResponseError";
    this.response = resp;
    this.body = body;
  }
}

export class NetworkError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "NetworkError";
  }
}

export function calculateBackoffDelayMs(
  retryNumber: number,
  baseDelayMs: number = DEFAULT_BASE_DELAY_MS,
  maxWaitMs: number = DEFAULT_MAX_WAIT_MS,
): number {
  const exponent = Math.max(0, retryNumber - 1);
  return Math.min(baseDelayMs * 2 ** exponent, maxWaitMs);
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || status >= 500;
}

function createAbortError(signal: AbortSignal): unknown {
  return signal.reason ?? new DOMException("The operation was aborted.", "AbortError");
}

function isAbortError(error: unknown, signal?: AbortSignal | null): boolean {
  if (signal?.aborted) return true;
  return (
    (error instanceof Error && error.name === "AbortError") ||
    (error instanceof DOMException && error.name === "AbortError")
  );
}

function sleep(delayMs: number, signal?: AbortSignal | null): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(createAbortError(signal));
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, delayMs);

    const onAbort = () => {
      clearTimeout(timer);
      reject(createAbortError(signal!));
    };

    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export async function fetchWithRetry(
  input: string | URL | Request,
  init?: RequestInit,
  retryOptions: RetryOptions = {},
): Promise<Response> {
  const signal = init?.signal;
  if (signal?.aborted) {
    throw createAbortError(signal);
  }

  const maxRetries = retryOptions.maxRetries ?? DEFAULT_MAX_RETRIES;
  const baseDelayMs = retryOptions.baseDelayMs ?? DEFAULT_BASE_DELAY_MS;
  const maxWaitMs = retryOptions.maxWaitMs ?? DEFAULT_MAX_WAIT_MS;
  const totalAttempts = maxRetries + 1;
  let lastError: unknown;
  let lastStatus: number | undefined;

  for (let attempt = 1; attempt <= totalAttempts; attempt += 1) {
    try {
      const response = await fetch(input, init);
      if (!isRetryableStatus(response.status)) {
        return response;
      }
      lastStatus = response.status;
      lastError = new Error(`HTTP ${response.status} ${response.statusText}`.trim());
    } catch (error) {
      if (isAbortError(error, signal)) {
        throw error;
      }
      lastStatus = undefined;
      lastError = error;
    }

    if (attempt < totalAttempts) {
      await sleep(calculateBackoffDelayMs(attempt, baseDelayMs, maxWaitMs), signal);
    }
  }

  const target =
    typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
  const detail =
    lastStatus !== undefined
      ? `last status ${lastStatus}`
      : lastError instanceof Error
        ? lastError.message
        : String(lastError);
  throw new NetworkError(
    `A network error occurred while requesting ${target} after ${totalAttempts} attempts (${detail}).`,
    { cause: lastError },
  );
}

export async function verifyResponse(resp: Response): Promise<Response> {
  if (!resp.ok) {
    const body = await resp.text().catch(() => undefined);
    throw new FetchResponseError(`${resp.status} ${resp.statusText}`, resp, body);
  }
  return resp;
}

export async function toJson<T>(resp: Response): Promise<T> {
  const verified = await verifyResponse(resp);
  return verified.json() as Promise<T>;
}

export async function toText(resp: Response): Promise<string> {
  const verified = await verifyResponse(resp);
  return verified.text();
}
