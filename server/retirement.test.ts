import { accessSync, constants, existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = resolve(import.meta.dirname, "..");

describe("retired sidecars and rclone Docker tooling", () => {
  it("removes scheduled sidecar directories from the financial-coach plugin", () => {
    const sidecarsDir = resolve(repoRoot, ".gemini/config/plugins/financial-coach/sidecars");
    expect(existsSync(sidecarsDir)).toBe(false);
  });

  it("removes scripts/rclone.sh and server/config/ directory", () => {
    expect(existsSync(resolve(repoRoot, "scripts/rclone.sh"))).toBe(false);
    expect(existsSync(resolve(repoRoot, "server/config/.gitkeep"))).toBe(false);
    expect(existsSync(resolve(repoRoot, "server/config/rclone.conf"))).toBe(false);
  });

  it("removes rclone references from .dockerignore and .gitignore", () => {
    const dockerignore = readFileSync(resolve(repoRoot, ".dockerignore"), "utf8");
    const gitignore = readFileSync(resolve(repoRoot, ".gitignore"), "utf8");
    expect(dockerignore).not.toMatch(/rclone/i);
    expect(gitignore).not.toMatch(/rclone/i);
  });
});

describe("event-driven orchestration and lifecycle scripts", () => {
  it("removes legacy scripts/print-statement.sh unmanaged browser wrapper", () => {
    expect(existsSync(resolve(repoRoot, "scripts/print-statement.sh"))).toBe(false);
  });

  it("configures server shared storage and DB in docker-compose.yaml without .cache volume or dockerized worker", () => {
    const compose = readFileSync(resolve(repoRoot, "docker-compose.yaml"), "utf8");
    expect(compose).toContain("DATABASE_URL");
    expect(compose).toContain("STORAGE_API_URL");
    expect(compose).not.toContain("./.cache:/app/.cache");
    expect(compose).not.toContain("financial-coach-worker:");
  });

  it("provides executable host-native systemd installer for worker and uses AgyCliClient", () => {
    const installerPath = resolve(repoRoot, "worker/scripts/install-service.sh");
    expect(existsSync(installerPath)).toBe(true);
    expect(() => accessSync(installerPath, constants.X_OK)).not.toThrow();

    const aiClientSource = readFileSync(resolve(repoRoot, "worker/src/ai-client.ts"), "utf8");
    expect(aiClientSource).toContain("AgyCliClient");
    expect(aiClientSource).not.toContain("LocalAiClient");
  });

  it("runs worker tests in root scripts/test.sh", () => {
    const rootTestScript = readFileSync(resolve(repoRoot, "scripts/test.sh"), "utf8");
    expect(rootTestScript).toContain("worker/scripts/test.sh");
  });
});
