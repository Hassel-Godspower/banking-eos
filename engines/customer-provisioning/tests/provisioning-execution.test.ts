import { describe, expect, it, vi } from "vitest";
import type { AuditContext, AuthorizationBoundary, ProvisioningAuditSink, ProvisioningPlan } from "../src/index.js";
import type { ProvisioningOperationStore, ProvisioningOrchestrator } from "../src/orchestrator.js";
import {
  DenyExternalStepApprovals, ProvisioningExecutionService, RegisteredProvisioningStepExecutor,
  type ExternalStepApprovalResolver,
} from "../src/provisioning-execution.js";

const actor: AuditContext = {
  actorId: "bank-admin", institutionId: "bank-tenant", correlationId: "correlation-1",
  occurredAt: "2027-01-02T12:00:00.000Z",
};
const plan: ProvisioningPlan = {
  operationId: "operation-123", deploymentId: "deployment-1", institutionId: "bank-tenant", configRevision: 1,
  plannedAt: actor.occurredAt, requiresApproval: true,
  steps: [
    { id: "prepare-local-records", idempotencyKey: "key-local", description: "Local setup", dependsOn: [], requiresExternalChangeApproval: false, timeoutSeconds: 30, retry: { maxAttempts: 2, backoffSeconds: [1] } },
    { id: "configure-external-idp", idempotencyKey: "key-idp", description: "External identity registration", dependsOn: ["prepare-local-records"], requiresExternalChangeApproval: true, timeoutSeconds: 60, retry: { maxAttempts: 2, backoffSeconds: [1] } },
  ],
};

function fixture(approved: ReadonlySet<string> = new Set()) {
  const operations = { getPlan: vi.fn(async () => plan) } as unknown as ProvisioningOperationStore;
  const authorization = { assertAllowed: vi.fn(async () => {}) } as unknown as AuthorizationBoundary;
  const approvals: ExternalStepApprovalResolver = { getApprovedStepIds: vi.fn(async () => approved), isStepApproved: vi.fn(async ({ stepId }) => approved.has(stepId)) };
  const orchestrator = { run: vi.fn(async (_plan, _actor, _options) => ({
    operationId: plan.operationId, state: "blocked" as const, completedStepIds: ["prepare-local-records"],
    skippedStepIds: [], blockedStepId: "configure-external-idp", errorCode: "EXTERNAL_APPROVAL_REQUIRED",
  })) } as unknown as ProvisioningOrchestrator;
  const audit = { record: vi.fn(async () => {}) } as unknown as ProvisioningAuditSink;
  return {
    service: new ProvisioningExecutionService(operations, authorization, approvals, orchestrator, audit),
    operations, authorization, approvals, orchestrator, audit,
  };
}

describe("customer provisioning execution boundary", () => {
  it("requires BE-004 execution authorization and resolves approvals server-side", async () => {
    const f = fixture(new Set(["configure-external-idp"]));
    await f.service.execute(actor, "bank-tenant", "operation-123", "worker-1");
    expect(f.authorization.assertAllowed).toHaveBeenCalledWith({
      actorId: "bank-admin", institutionId: "bank-tenant", action: "institution.provisioning.execute", resourceId: "operation-123",
    });
    expect(f.approvals.getApprovedStepIds).toHaveBeenCalledWith({ institutionId: "bank-tenant", operationId: "operation-123" });
    expect(f.orchestrator.run).toHaveBeenCalledWith(plan, actor, expect.objectContaining({
      approvedExternalStepIds: new Set(["configure-external-idp"]), workerId: "worker-1",
      isExternalStepApproved: expect.any(Function),
    }));
    expect(f.audit.record).toHaveBeenCalledOnce();
  });

  it("fails closed when the approval store is not configured", async () => {
    const f = fixture(await new DenyExternalStepApprovals().getApprovedStepIds({ institutionId: "bank-tenant", operationId: "operation-123" }));
    await f.service.execute(actor, "bank-tenant", "operation-123");
    expect(f.orchestrator.run).toHaveBeenCalledWith(plan, actor, expect.objectContaining({ approvedExternalStepIds: new Set(), isExternalStepApproved: expect.any(Function) }));
  });

  it("rejects approvals for steps that are not external changes in the plan", async () => {
    const f = fixture(new Set(["prepare-local-records"]));
    await expect(f.service.execute(actor, "bank-tenant", "operation-123")).rejects.toThrow("outside the external-change plan");
    expect(f.orchestrator.run).not.toHaveBeenCalled();
  });

  it("does not execute across an institution boundary", async () => {
    const f = fixture();
    await expect(f.service.execute(actor, "another-bank", "operation-123")).rejects.toThrow("matching institution scope");
    expect(f.authorization.assertAllowed).not.toHaveBeenCalled();
  });

  it("fails closed if BE-004 denies execution", async () => {
    const f = fixture();
    vi.mocked(f.authorization.assertAllowed).mockRejectedValueOnce(new Error("DENIED"));
    await expect(f.service.execute(actor, "bank-tenant", "operation-123")).rejects.toThrow("DENIED");
    expect(f.operations.getPlan).not.toHaveBeenCalled();
  });
});

describe("registered provisioning executor", () => {
  it("dispatches only registered step IDs and passes the stable idempotency key", async () => {
    const handler = { stepId: "prepare-local-records", execute: vi.fn(async () => ({ outputDigest: "sha256:ok" })) };
    const executor = new RegisteredProvisioningStepExecutor([handler]);
    const step = plan.steps[0]!;
    await expect(executor.execute({ plan, step, context: actor, signal: new AbortController().signal })).resolves.toEqual({ outputDigest: "sha256:ok" });
    expect(handler.execute).toHaveBeenCalledWith(expect.objectContaining({ idempotencyKey: "key-local" }));
  });

  it("rejects unregistered step IDs and duplicate handler registrations", async () => {
    const executor = new RegisteredProvisioningStepExecutor([]);
    await expect(executor.execute({ plan, step: plan.steps[0]!, context: actor, signal: new AbortController().signal })).rejects.toMatchObject({ name: "STEP_HANDLER_NOT_REGISTERED" });
    expect(() => new RegisteredProvisioningStepExecutor([
      { stepId: "prepare-local-records", execute: async () => ({}) },
      { stepId: "prepare-local-records", execute: async () => ({}) },
    ])).toThrow("Duplicate provisioning handler");
  });
});
