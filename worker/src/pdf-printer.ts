import { chromium } from "playwright-core";
import type { YearMonthCode } from "@app/bank-statement/year-month-code";

export interface RenderStatementPdfOptions {
  yearMonth: YearMonthCode;
  cdpUrl: string;
  dashboardBaseUrl: string;
}

export async function resolveCdpWebSocketUrl(cdpUrl: string): Promise<string> {
  if (cdpUrl.startsWith("ws://") || cdpUrl.startsWith("wss://")) {
    return cdpUrl;
  }

  const baseUrl = new URL(cdpUrl);
  const versionUrl = new URL("/json/version", baseUrl);
  const response = await fetch(versionUrl);
  if (!response.ok) {
    throw new Error(
      `Failed to resolve CDP WebSocket URL from ${versionUrl.toString()}: HTTP ${response.status} ${response.statusText}`,
    );
  }

  const payload = (await response.json()) as { webSocketDebuggerUrl?: unknown };
  if (typeof payload.webSocketDebuggerUrl !== "string" || !payload.webSocketDebuggerUrl) {
    throw new Error(
      `CDP /json/version response from ${versionUrl.toString()} did not include webSocketDebuggerUrl.`,
    );
  }

  const wsUrl = new URL(payload.webSocketDebuggerUrl);
  wsUrl.protocol = baseUrl.protocol === "https:" ? "wss:" : "ws:";
  wsUrl.hostname = baseUrl.hostname;
  wsUrl.port = baseUrl.port;
  return wsUrl.toString();
}

export async function renderStatementPdf(options: RenderStatementPdfOptions): Promise<Buffer> {
  const baseUrl = options.dashboardBaseUrl.replace(/\/+$/, "");
  const targetUrl = `${baseUrl}/statements/${options.yearMonth}`;
  const wsUrl = await resolveCdpWebSocketUrl(options.cdpUrl);
  const browser = await chromium.connectOverCDP(wsUrl);

  try {
    const context = await browser.newContext({ ignoreHTTPSErrors: true });
    try {
      const page = await context.newPage();
      await page.goto(targetUrl, { waitUntil: "networkidle", timeout: 60_000 });
      await page.waitForSelector("my-body", { timeout: 30_000 });
      const pdfBytes = await page.pdf({
        format: "A4",
        printBackground: true,
      });
      return Buffer.from(pdfBytes);
    } finally {
      await context.close().catch(() => undefined);
    }
  } finally {
    await browser.close().catch(() => undefined);
  }
}
