import { afterEach, describe, expect, it, vi } from "vitest";
import type { Server } from "node:http";
import { createInstallerServer } from "../src/installer-http.js";
import type { InstitutionInstallerService, InstallerActorContext, SaveInstitutionDraftInput } from "../src/installer-service.js";

const actor: InstallerActorContext = {
  actorId: "trusted-operator", institutionId: "bank-tenant-a",
  correlationId: "server-generated-correlation", occurredAt: "2027-01-02T12:00:00.000Z",
};
const servers: Server[] = [];
async function start(authenticated: boolean) {
  const service = {
    saveDraft: vi.fn(async (_actor: InstallerActorContext, input: SaveInstitutionDraftInput) => ({
      institutionId: input.institutionId, revision: input.revision,
      contentDigest: "a".repeat(64), schemaVersion: "1.0",
    })),
  } as unknown as InstitutionInstallerService;
  const server = createInstallerServer({
    service,
    externalApprovals: {
      approve: vi.fn(async (_actor, _institutionId, _operationId, stepIds: string[]) => stepIds.map((stepId: string) => ({ institutionId: actor.institutionId, operationId: "operation-123", stepId, status: "approved" as const, approvedBy: actor.actorId, approvedAt: actor.occurredAt }))),
      revoke: vi.fn(async () => []),
      list: vi.fn(async () => []),
    },
    authenticator: { authenticate: vi.fn(async () => authenticated ? actor : null) },
    runInInstitutionScope: async (_institutionId, work) => work(),
  });
  servers.push(server);
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No listener address.");
  return { service, base: "http://127.0.0.1:" + address.port };
}
afterEach(async () => {
  await Promise.all(servers.splice(0).map(server => new Promise<void>(resolve => server.close(() => resolve()))));
});

describe("customer installer HTTP boundary", () => {
  it("exposes only a minimal health response without authentication", async () => {
    const { base } = await start(false);
    const response = await fetch(base + "/healthz");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ status: "ok", service: "banking-eos-installer" });
  });

  it("rejects unauthenticated configuration writes", async () => {
    const { base, service } = await start(false);
    const response = await fetch(base + "/api/installer/v1/institutions/bank-tenant-a/configuration/drafts", {
      method: "POST", headers: { "content-type": "application/json", authorization: "Bearer test-token" },
      body: JSON.stringify({ revision: 1, setup: {} }),
    });
    expect(response.status).toBe(401);
    expect(service.saveDraft).not.toHaveBeenCalled();
  });

  it("derives actor scope from the verified authenticator, not request JSON", async () => {
    const { base, service } = await start(true);
    const response = await fetch(base + "/api/installer/v1/institutions/bank-tenant-a/configuration/drafts", {
      method: "POST", headers: { "content-type": "application/json", authorization: "Bearer test-token" },
      body: JSON.stringify({ revision: 2, setup: {}, actorId: "attacker", institutionId: "bank-tenant-b" }),
    });
    expect(response.status).toBe(201);
    expect(service.saveDraft).toHaveBeenCalledWith(actor, { institutionId: "bank-tenant-a", revision: 2, setup: {} });
  });

  it("restores a saved configuration draft through the authenticated institution-scoped route", async () => {
    const saved = { institutionId: "bank-tenant-a", revision: 3, schemaVersion: "1.0", contentDigest: "d".repeat(64), content: { institutionId: "bank-tenant-a" }, status: "draft" as const };
    const { base, service } = await start(true);
    service.getDraft = vi.fn(async () => saved);
    const response = await fetch(base + "/api/installer/v1/institutions/bank-tenant-a/configuration/3", {
      headers: { authorization: "Bearer test-token" },
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(saved);
    expect(service.getDraft).toHaveBeenCalledWith(actor, "bank-tenant-a", 3);
  });

  it("serves the self-hosted installer console from the same origin", async () => {
    const { base } = await start(false);
    const response = await fetch(base + "/installer");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    expect(await response.text()).toContain("Configure your institution");
  });


  it("routes external-step approvals through the authenticated service", async () => {
    const { base } = await start(true);
    const response = await fetch(base + "/api/installer/v1/institutions/bank-tenant-a/provisioning/operations/operation-123/approvals", {
      method: "POST", headers: { "content-type": "application/json", authorization: "Bearer test-token" },
      body: JSON.stringify({ stepIds: ["configure-federated-identity"] }),
    });
    expect(response.status).toBe(200);
    expect((await response.json()).approvals[0].stepId).toBe("configure-federated-identity");
  });

  it("rejects malformed approval bodies before calling the approval service", async () => {
    const { base } = await start(true);
    const response = await fetch(base + "/api/installer/v1/institutions/bank-tenant-a/provisioning/operations/operation-123/approvals", {
      method: "POST", headers: { "content-type": "application/json", authorization: "Bearer test-token" },
      body: JSON.stringify({ stepIds: "configure-federated-identity" }),
    });
    expect(response.status).toBe(400);
  });

  it("rejects non-JSON write requests", async () => {
    const { base, service } = await start(true);
    const response = await fetch(base + "/api/installer/v1/institutions/bank-tenant-a/configuration/drafts", {
      method: "POST", headers: { "content-type": "text/plain", authorization: "Bearer test-token" }, body: "hello",
    });
    expect(response.status).toBe(415);
    expect(service.saveDraft).not.toHaveBeenCalled();
  });
});
