import { describe, expect, it, vi } from "vitest";
import { InstitutionInstallerService } from "../src/installer-service.js";
import type { InstitutionConfigurationRegistry } from "../src/postgres-store.js";
import type { ProvisioningOperationStore } from "../src/orchestrator.js";
import type { AuthorizationBoundary, ProvisioningAuditSink } from "../src/index.js";
import type { InstitutionSetup } from "../src/institution-setup.js";
import { computeContentDigest } from "../src/postgres-store.js";

const setup: InstitutionSetup = {
  schemaVersion: "1.0", deploymentId: "deployment-1", institutionId: "bank-1",
  legalName: "Example Bank Limited", displayName: "Example Bank", institutionType: "commercial-bank",
  jurisdiction: { countryCode: "NG", regulatoryRegions: ["NG"] },
  localisation: { locale: "en-NG", timeZone: "Africa/Lagos", currency: "NGN" },
  organisationUnits: [{ id: "hq", name: "Head Office", kind: "head-office" }],
  roleProfiles: [{ id: "employee", name: "Employee", scope: "self" }],
  enabledModules: ["organisation", "workforce"],
  identity: { mode: "local-bootstrap" }, integrations: [],
};
const actor = {
  actorId: "operator-1", institutionId: "bank-1", correlationId: "corr-1",
  occurredAt: "2027-01-02T10:00:00.000Z",
};
function fixture() {
  const configurations = {
    saveDraft: vi.fn(async (input: any) => ({ institutionId: input.institutionId, revision: input.revision, contentDigest: computeContentDigest(setup), schemaVersion: "1.0" })),
    getDraft: vi.fn(async () => ({ content: setup, contentDigest: computeContentDigest(setup), schemaVersion: "1.0" })),
    approve: vi.fn(async (input: any) => ({ institutionId: input.institutionId, revision: input.revision, contentDigest: "a".repeat(64), schemaVersion: "1.0", approvedBy: input.actorId, approvedAt: input.approvedAt })),
    getApproved: vi.fn(async () => ({ ref: { institutionId: "bank-1", revision: 1, contentDigest: computeContentDigest(setup), schemaVersion: "1.0", approvedBy: "operator-1", approvedAt: actor.occurredAt }, content: setup })),
  } as unknown as InstitutionConfigurationRegistry;
  const operations = { createOrGet: vi.fn(async () => {}), getStatus: vi.fn(async () => null) } as unknown as ProvisioningOperationStore;
  const authorization = { assertAllowed: vi.fn(async () => {}) } as unknown as AuthorizationBoundary;
  const audit = { record: vi.fn(async () => {}) } as unknown as ProvisioningAuditSink;
  return { service: new InstitutionInstallerService(configurations, operations, authorization, audit), configurations, operations, authorization, audit };
}

describe("InstitutionInstallerService", () => {
  it("validates and saves a draft only after BE-004 authorization", async () => {
    const f = fixture();
    await f.service.saveDraft(actor, { institutionId: "bank-1", revision: 1, setup });
    expect(f.authorization.assertAllowed).toHaveBeenCalledWith({ actorId: "operator-1", institutionId: "bank-1", action: "institution.configuration.create" });
    expect(f.configurations.saveDraft).toHaveBeenCalledOnce();
    expect(f.audit.record).toHaveBeenCalledOnce();
  });

  it("rejects a cross-institution setup before persistence", async () => {
    const f = fixture();
    await expect(f.service.saveDraft(actor, { institutionId: "bank-1", revision: 1, setup: { ...setup, institutionId: "bank-2" } })).rejects.toThrow("does not match");
    expect(f.configurations.saveDraft).not.toHaveBeenCalled();
  });

  it("fails closed when BE-004 denies draft creation", async () => {
    const f = fixture();
    vi.mocked(f.authorization.assertAllowed).mockRejectedValueOnce(new Error("DENIED"));
    await expect(f.service.saveDraft(actor, { institutionId: "bank-1", revision: 1, setup })).rejects.toThrow("DENIED");
    expect(f.configurations.saveDraft).not.toHaveBeenCalled();
  });

  it("restores a persisted draft only after BE-004 read authorization and digest verification", async () => {
    const f = fixture();
    const result = await f.service.getDraft(actor, "bank-1", 1);
    expect(result.content).toEqual(setup);
    expect(result.contentDigest).toBe(computeContentDigest(setup));
    expect(f.authorization.assertAllowed).toHaveBeenCalledWith({
      actorId: "operator-1", institutionId: "bank-1", action: "institution.configuration.read", resourceId: "1",
    });
  });

  it("restores an approved revision so the customer can resume plan preparation", async () => {
    const f = fixture();
    vi.mocked(f.configurations.getDraft).mockResolvedValueOnce(null);
    const result = await f.service.getDraft(actor, "bank-1", 1);
    expect(result.status).toBe("approved");
    expect(result.approvedBy).toBe("operator-1");
    expect(result.content).toEqual(setup);
  });

  it("refuses to restore a draft whose stored digest does not match its content", async () => {
    const f = fixture();
    vi.mocked(f.configurations.getDraft).mockResolvedValueOnce({
      content: setup, contentDigest: "c".repeat(64), schemaVersion: "1.0",
    });
    await expect(f.service.getDraft(actor, "bank-1", 1)).rejects.toThrow("integrity check");
  });

  it("approves a draft only through the authorization boundary", async () => {
    const f = fixture();
    const result = await f.service.approveDraft(actor, "bank-1", 1);
    expect(result.approvedBy).toBe("operator-1");
    expect(f.authorization.assertAllowed).toHaveBeenCalledWith({ actorId: "operator-1", institutionId: "bank-1", action: "institution.configuration.approve", resourceId: "1" });
  });

  it("refuses approval when stored draft content has been tampered with", async () => {
    const f = fixture();
    vi.mocked(f.configurations.getDraft).mockResolvedValueOnce({
      content: setup, contentDigest: "b".repeat(64), schemaVersion: "1.0",
    });
    await expect(f.service.approveDraft(actor, "bank-1", 1)).rejects.toThrow("integrity check");
    expect(f.configurations.approve).not.toHaveBeenCalled();
  });

  it("prepares a durable plan only from an approved scoped revision", async () => {
    const f = fixture();
    const plan = await f.service.prepareProvisioning(actor, {
      institutionId: "bank-1", revision: 1, operationId: "op-1", plannedAt: actor.occurredAt,
    });
    expect(plan.institutionId).toBe("bank-1");
    expect(f.operations.createOrGet).toHaveBeenCalledOnce();
    expect(f.audit.record).toHaveBeenCalledOnce();
  });

  it("returns operation status only after scoped authorization", async () => {
    const f = fixture();
    const status = {
      operationId: "operation-123", institutionId: "bank-1", configRevision: 1, state: "provisioning" as const,
      createdAt: actor.occurredAt, updatedAt: actor.occurredAt, steps: [],
    };
    vi.mocked(f.operations.getStatus).mockResolvedValueOnce(status);
    await expect(f.service.getProvisioningStatus(actor, "bank-1", "operation-123")).resolves.toEqual(status);
    expect(f.authorization.assertAllowed).toHaveBeenCalledWith({
      actorId: "operator-1", institutionId: "bank-1", action: "institution.provisioning.status.read", resourceId: "operation-123",
    });
  });

  it("does not create an operation when no approved revision exists", async () => {
    const f = fixture();
    vi.mocked(f.configurations.getApproved).mockResolvedValueOnce(null);
    await expect(f.service.prepareProvisioning(actor, {
      institutionId: "bank-1", revision: 1, operationId: "op-1", plannedAt: actor.occurredAt,
    })).rejects.toThrow("approved configuration revision");
    expect(f.operations.createOrGet).not.toHaveBeenCalled();
  });
});
