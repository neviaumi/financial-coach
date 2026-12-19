import { http, HttpResponse } from "msw/http";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { resolveCdpWebSocketUrl } from "./pdf-printer.ts";

const server = setupServer();

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

describe("resolveCdpWebSocketUrl", () => {
  it("rewrites advertised localhost port to match the requested http CDP base URL", async () => {
    server.use(
      http.get("http://127.0.0.1:9222/json/version", () =>
        HttpResponse.json({
          webSocketDebuggerUrl: "ws://localhost:9223/devtools/browser/abc",
        }),
      ),
    );

    const resolved = await resolveCdpWebSocketUrl("http://127.0.0.1:9222");
    expect(resolved).toBe("ws://127.0.0.1:9222/devtools/browser/abc");
  });

  it("rewrites protocol and host to wss for https CDP base URLs", async () => {
    server.use(
      http.get("https://browser.home.handy-david.dev/json/version", () =>
        HttpResponse.json({
          webSocketDebuggerUrl: "ws://localhost:9223/devtools/browser/abc",
        }),
      ),
    );

    const resolved = await resolveCdpWebSocketUrl("https://browser.home.handy-david.dev");
    expect(resolved).toBe("wss://browser.home.handy-david.dev/devtools/browser/abc");
  });

  it("returns direct ws:// and wss:// URLs unchanged", async () => {
    const directWs = "ws://127.0.0.1:9222/devtools/browser/direct";
    const directWss = "wss://browser.home.handy-david.dev/devtools/browser/direct";

    expect(await resolveCdpWebSocketUrl(directWs)).toBe(directWs);
    expect(await resolveCdpWebSocketUrl(directWss)).toBe(directWss);
  });
});
