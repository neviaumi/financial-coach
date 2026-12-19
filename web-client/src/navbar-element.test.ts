import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const srcDir = import.meta.dirname;

describe("navbar-element print exclusion and Web Awesome compliance", () => {
  it("hides my-navbar under @media print and closes open dropdowns on beforeprint", async () => {
    const navbarSource = await readFile(resolve(srcDir, "navbar-element.ts"), "utf8");

    expect(navbarSource).toContain("@media print");
    expect(navbarSource).toMatch(/:host\s*\{\s*display:\s*none\s*!important;\s*\}/);
    expect(navbarSource).toContain("beforeprint");
    expect(navbarSource).toContain("wa-dropdown");

    // Web Awesome breadcrumb + dropdown composition (navigation-only, no export buttons)
    expect(navbarSource).toContain("<wa-breadcrumb");
    expect(navbarSource).toContain("<wa-breadcrumb-item");
    expect(navbarSource).toContain("<wa-dropdown");
    expect(navbarSource).toContain("<wa-dropdown-item");
    expect(navbarSource).toContain("<wa-button");
    expect(navbarSource).toContain("<wa-avatar");
    expect(navbarSource).not.toMatch(/<wa-[a-z0-9-]+[^>]*\/>/);
    expect(navbarSource).not.toContain("::part(base)");
    expect(navbarSource).not.toMatch(/size=["']?(small|medium|large)\b/);
    expect(navbarSource).not.toMatch(/download\s*pdf|download\s*csv|export\s+csv/i);
  });

  it("hides my-navbar and clears screen-only shell spacing under @media print in page-element", async () => {
    const pageSource = await readFile(resolve(srcDir, "page-element.ts"), "utf8");

    expect(pageSource).toContain("<my-navbar");
    expect(pageSource).toContain("@media print");
    expect(pageSource).toMatch(/my-navbar\s*\{\s*display:\s*none\s*!important;\s*\}/);
    expect(pageSource).toContain("popstate");
    expect(pageSource).toContain("replaceState");
    expect(pageSource).toContain("pushState");
    expect(pageSource).toContain("<wa-callout");
  });
});
