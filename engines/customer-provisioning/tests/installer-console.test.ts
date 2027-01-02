import { describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname ?? process.cwd(), "../console");

describe("customer installer console assets", () => {
  it("provides a same-origin configuration workflow without third-party scripts", async () => {
    const html = await readFile(resolve(root, "index.html"), "utf8");
    const js = await readFile(resolve(root, "app.js"), "utf8");
    expect(html).toContain('src="./app.js"');
    expect(html).toContain('content="default-src');
    expect(html).toContain('id="accessToken" type="password"');
    expect(js).toContain("/api/installer/v1/institutions/");
    expect(js).toContain("credentials: \"omit\"");
    expect(js).toContain("Save configuration draft");
    expect(js).toContain("Approve saved revision");
    expect(js).not.toMatch(/localStorage|sessionStorage|document\.cookie|XMLHttpRequest|WebSocket/);
    expect(html).not.toMatch(/https?:\/\//);
  });
});
