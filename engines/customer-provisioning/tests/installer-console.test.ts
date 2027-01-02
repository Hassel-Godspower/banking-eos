import { describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../console");

describe("customer installer console assets", () => {
  it("provides a same-origin configuration workflow without third-party scripts", async () => {
    const html = await readFile(resolve(root, "index.html"), "utf8");
    const js = await readFile(resolve(root, "app.js"), "utf8");
    expect(html).toContain('src="./app.js"');
    expect(html).toContain('content="default-src');
    expect(html).toContain('id="accessToken" type="password"');
    expect(js).toContain("loadDraft");
    expect(js).toContain("Saved draft restored");
    expect(js).toContain("operationId");
    expect(js).toContain("/api/installer/v1/institutions/");
    expect(js).toContain("credentials: \"omit\"");
    expect(html).toContain("Save configuration draft");
    expect(html).toContain("Approve saved revision");
    expect(html).toContain("Approve selected external steps");
    expect(html).toContain("Revoke selected approvals");
    expect(js).toContain('approvalPath() + "/revoke"');
    expect(js).toContain("refreshApprovalState");
    expect(js).not.toMatch(/localStorage|sessionStorage|document\.cookie|XMLHttpRequest|WebSocket/);
    expect(html).not.toMatch(/https?:\/\//);
  });
});
