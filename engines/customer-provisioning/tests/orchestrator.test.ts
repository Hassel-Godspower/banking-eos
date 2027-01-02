import { describe, expect, it } from "vitest";
import { ProvisioningOrchestrator, validateProvisioningPlan, type ProvisioningOperationStore, type ProvisioningStepExecutor } from "../src/orchestrator.js";
import type { AuditContext, ProvisioningPlan, ProvisioningStep } from "../src/index.js";

const step = (id: string, dependsOn: string[] = [], requiresExternalChangeApproval = false): ProvisioningStep => ({
  id, idempotencyKey: `key-${id}`, description: id, dependsOn, requiresExternalChangeApproval,
  timeoutSeconds: 30, retry: { maxAttempts: 2, backoffSeconds: [1] },
});
const plan: ProvisioningPlan = {
  operationId: "op-1", deploymentId: "dep-1", institutionId: "bank-1", configRevision: 1,
  steps: [step("schema"), step("identity", ["schema"]), step("edge-route", ["identity"], true)],
  plannedAt: "2027-01-02T09:00:00.000Z", requiresApproval: true,
};
const context: AuditContext = { actorId: "operator-1", institutionId: "bank-1", correlationId: "corr-1", occurredAt: "2027-01-02T09:00:00.000Z" };

class MemoryStore implements ProvisioningOperationStore {
  states = new Map<string, "pending" | "running" | "succeeded" | "failed-retryable" | "failed-terminal">();
  operationState = "";
  async getStatus() { return null; }
  async getPlan() { return plan; }
  async createOrGet() {}
  async claimStep(_institution: string, _op: string, s: ProvisioningStep): Promise<"claimed" | "already-succeeded" | "already-running"> {
    const state = this.states.get(s.id) ?? "pending";
    if (state === "succeeded") return "already-succeeded";
    if (state === "running") return "already-running";
    this.states.set(s.id, "running");
    return "claimed";
  }
  async markStepSucceeded(_institution: string, _op: string, id: string) { this.states.set(id, "succeeded"); }
  async markStepFailed(_institution: string, _op: string, id: string, _code: string, retryable: boolean) { this.states.set(id, retryable ? "failed-retryable" : "failed-terminal"); }
  async markOperationState(_institution: string, _op: string, state: string) { this.operationState = state; }
  async getStepState(_institution: string, _op: string, id: string) { return this.states.get(id) ?? "pending"; }
  async getStepAttemptCount() { return 0; }
}

describe("provisioning orchestrator", () => {
  it("validates dependency graphs and rejects cycles", () => {
    expect(validateProvisioningPlan(plan)).toEqual([]);
    expect(validateProvisioningPlan({ ...plan, steps: [step("a", ["b"]), step("b", ["a"])] })).toContain("provisioning plan contains a dependency cycle");
  });

  it("blocks external changes until the exact step is approved", async () => {
    const store = new MemoryStore();
    const executed: string[] = [];
    const executor: ProvisioningStepExecutor = { execute: async ({ step: s }) => { executed.push(s.id); return {}; } };
    const result = await new ProvisioningOrchestrator(store, executor).run(plan, context);
    expect(result.state).toBe("blocked");
    expect(executed).toEqual(["schema", "identity"]);
    expect(store.operationState).toBe("failed-retryable");
  });

  it("executes approved steps in dependency order and records completion", async () => {
    const store = new MemoryStore();
    const executed: string[] = [];
    const executor: ProvisioningStepExecutor = { execute: async ({ step: s }) => { executed.push(s.id); return {}; } };
    const result = await new ProvisioningOrchestrator(store, executor).run(plan, context, { approvedExternalStepIds: new Set(["edge-route"]) });
    expect(result.state).toBe("ready");
    expect(executed).toEqual(["schema", "identity", "edge-route"]);
  });

  it("rechecks an external approval immediately before claiming the step", async () => {
    const store = new MemoryStore();
    const executed: string[] = [];
    const executor: ProvisioningStepExecutor = { execute: async ({ step: s }) => { executed.push(s.id); return {}; } };
    const isApproved = async () => false;
    const result = await new ProvisioningOrchestrator(store, executor).run(plan, context, { approvedExternalStepIds: new Set(["edge-route"]), isExternalStepApproved: isApproved });
    expect(result.state).toBe("blocked");
    expect(result.blockedStepId).toBe("edge-route");
    expect(executed).toEqual(["schema", "identity"]);
    expect(store.states.get("edge-route")).toBeUndefined();
  });

  it("aborts a step when its configured timeout elapses and records a retryable failure", async () => {
    const store = new MemoryStore();
    const shortPlan = { ...plan, steps: [{ ...step("slow"), timeoutSeconds: 1 }] };
    const executor: ProvisioningStepExecutor = {
      execute: ({ signal }) => new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
      }),
    };
    const result = await new ProvisioningOrchestrator(store, executor).run(shortPlan, context);
    expect(result.state).toBe("failed-retryable");
    expect(result.errorCode).toBe("STEP_TIMEOUT");
    expect(store.states.get("slow")).toBe("failed-retryable");
  });

  it("refuses cross-institution operation context", async () => {
    const store = new MemoryStore();
    const executor: ProvisioningStepExecutor = { execute: async () => ({}) };
    await expect(new ProvisioningOrchestrator(store, executor).run(plan, { ...context, institutionId: "other-bank" })).rejects.toThrow("audit institution does not match");
  });
});
