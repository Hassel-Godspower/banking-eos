import { randomUUID } from "node:crypto";
import type { AuditContext, ProvisioningPlan, ProvisioningStep } from "./index.js";

export type StepClaim = "claimed" | "already-succeeded" | "already-running" | "approval-required";

export interface ProvisioningStepStatus {
  stepId: string;
  state: "pending" | "running" | "succeeded" | "failed-retryable" | "failed-terminal";
  attemptCount: number;
  errorCode?: string;
  updatedAt: string;
  leaseOwner?: string;
  leaseExpiresAt?: string;
}
export interface ProvisioningOperationStatus {
  operationId: string;
  institutionId: string;
  configRevision: number;
  state: "provisioning" | "ready" | "failed-retryable" | "failed-terminal";
  createdAt: string;
  updatedAt: string;
  steps: ProvisioningStepStatus[];
}

export interface ProvisioningOperationStore {
  getStatus(institutionId: string, operationId: string): Promise<ProvisioningOperationStatus | null>;
  getPlan(institutionId: string, operationId: string): Promise<ProvisioningPlan | null>;
  /** Atomically create an operation or return the existing operation for this operationId. */
  createOrGet(plan: ProvisioningPlan, context: AuditContext): Promise<void>;
  /** Atomically claim a step using its idempotency key; concurrent workers must not both claim it. */
  claimStep(institutionId: string, operationId: string, step: ProvisioningStep, attempt: number, lease: { workerId: string; leaseSeconds: number }): Promise<StepClaim>;
  markStepSucceeded(institutionId: string, operationId: string, stepId: string, outputDigest: string | undefined, workerId: string): Promise<void>;
  markStepFailed(institutionId: string, operationId: string, stepId: string, errorCode: string, retryable: boolean, workerId: string): Promise<void>;
  markOperationState(institutionId: string, operationId: string, state: "provisioning" | "ready" | "failed-retryable" | "failed-terminal"): Promise<void>;
  getStepState(institutionId: string, operationId: string, stepId: string): Promise<"pending" | "running" | "succeeded" | "failed-retryable" | "failed-terminal">;
  getStepAttemptCount(institutionId: string, operationId: string, stepId: string): Promise<number>;
  getStepAttemptCount(institutionId: string, operationId: string, stepId: string): Promise<number>;
}

export interface ProvisioningStepExecutor {
  execute(input: { plan: ProvisioningPlan; step: ProvisioningStep; context: AuditContext; signal: AbortSignal }): Promise<{ outputDigest?: string }>;
}

export interface ProvisioningRunOptions {
  /** Exact step IDs explicitly approved by an authorized customer operator. */
  approvedExternalStepIds?: ReadonlySet<string>;
  /** Optional just-in-time approval check performed immediately before an external step is claimed. */
  isExternalStepApproved?: (stepId: string) => Promise<boolean>;
  /** Stable identifier for this customer-managed worker process. */
  workerId?: string;
}

export interface ProvisioningRunResult {
  operationId: string;
  state: "ready" | "failed-retryable" | "failed-terminal" | "blocked";
  completedStepIds: string[];
  skippedStepIds: string[];
  blockedStepId?: string;
  errorCode?: string;
}

export class ProvisioningPlanError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProvisioningPlanError";
  }
}

export function validateProvisioningPlan(plan: ProvisioningPlan): string[] {
  const errors: string[] = [];
  if (!plan.operationId.trim()) errors.push("operationId is required");
  if (!plan.deploymentId.trim()) errors.push("deploymentId is required");
  if (!plan.institutionId.trim()) errors.push("institutionId is required");
  if (!Number.isInteger(plan.configRevision) || plan.configRevision < 1) errors.push("configRevision must be a positive integer");
  if (!Array.isArray(plan.steps) || plan.steps.length === 0) errors.push("at least one provisioning step is required");

  const ids = new Set<string>();
  const keys = new Set<string>();
  for (const step of plan.steps ?? []) {
    if (!step.id.trim()) errors.push("step id is required");
    if (ids.has(step.id)) errors.push(`duplicate step id: ${step.id}`);
    ids.add(step.id);
    if (!step.idempotencyKey.trim()) errors.push(`idempotency key is required for ${step.id}`);
    if (keys.has(step.idempotencyKey)) errors.push(`duplicate idempotency key: ${step.idempotencyKey}`);
    keys.add(step.idempotencyKey);
    if (!Number.isInteger(step.timeoutSeconds) || step.timeoutSeconds < 1) errors.push(`invalid timeout for ${step.id}`);
    if (!Number.isInteger(step.retry.maxAttempts) || step.retry.maxAttempts < 1) errors.push(`invalid maxAttempts for ${step.id}`);
    if (step.retry.backoffSeconds.some((n) => !Number.isFinite(n) || n < 0)) errors.push(`invalid retry backoff for ${step.id}`);
  }

  for (const step of plan.steps ?? []) {
    for (const dependency of step.dependsOn) {
      if (!ids.has(dependency)) errors.push(`unknown dependency ${dependency} for ${step.id}`);
      if (dependency === step.id) errors.push(`step cannot depend on itself: ${step.id}`);
    }
  }

  // Kahn's algorithm detects cycles without relying on caller-provided ordering.
  const remaining = new Map((plan.steps ?? []).map((s) => [s.id, new Set(s.dependsOn)]));
  let ready = [...remaining].filter(([, deps]) => deps.size === 0).map(([id]) => id);
  let visited = 0;
  while (ready.length) {
    const id = ready.shift()!;
    visited += 1;
    for (const [candidate, deps] of remaining) {
      if (deps.delete(id) && deps.size === 0) ready.push(candidate);
    }
  }
  if (visited !== remaining.size) errors.push("provisioning plan contains a dependency cycle");
  if (!Number.isFinite(Date.parse(plan.plannedAt))) errors.push("plannedAt must be an ISO-compatible timestamp");
  return errors;
}

/**
 * Sequential, resumable orchestration. The store is the concurrency/idempotency authority;
 * executors must themselves honor the supplied step idempotency key at external boundaries.
 */
export class ProvisioningOrchestrator {
  constructor(
    private readonly store: ProvisioningOperationStore,
    private readonly executor: ProvisioningStepExecutor,
  ) {}

  async run(plan: ProvisioningPlan, context: AuditContext, options: ProvisioningRunOptions = {}): Promise<ProvisioningRunResult> {
    const errors = validateProvisioningPlan(plan);
    if (errors.length) throw new ProvisioningPlanError(errors.join("; "));
    if (context.institutionId !== plan.institutionId) throw new ProvisioningPlanError("audit institution does not match provisioning plan");
    if (!context.actorId.trim() || !context.correlationId.trim()) throw new ProvisioningPlanError("actorId and correlationId are required");

    await this.store.createOrGet(plan, context);
    await this.store.markOperationState(plan.institutionId, plan.operationId, "provisioning");
    const completedStepIds: string[] = [];
    const skippedStepIds: string[] = [];
    const completed = new Set<string>();
    const pending = new Map(plan.steps.map((step) => [step.id, step]));
    const workerId = options.workerId ?? randomUUID();

    while (pending.size) {
      const runnable = [...pending.values()].find((step) => step.dependsOn.every((id) => completed.has(id)));
      if (!runnable) {
        const blockedStepId = pending.keys().next().value as string;
        await this.store.markOperationState(plan.institutionId, plan.operationId, "failed-terminal");
        return { operationId: plan.operationId, state: "failed-terminal", completedStepIds, skippedStepIds, blockedStepId, errorCode: "DEPENDENCY_NOT_COMPLETED" };
      }


      const existing = await this.store.getStepState(plan.institutionId, plan.operationId, runnable.id);
      if (existing === "succeeded") {
        completed.add(runnable.id);
        skippedStepIds.push(runnable.id);
        pending.delete(runnable.id);
        continue;
      }
      if (existing === "failed-terminal") {
        await this.store.markOperationState(plan.institutionId, plan.operationId, "failed-terminal");
        return { operationId: plan.operationId, state: "failed-terminal", completedStepIds, skippedStepIds, blockedStepId: runnable.id, errorCode: "STEP_TERMINAL_FAILURE" };
      }

      const attempt = (await this.store.getStepAttemptCount(plan.institutionId, plan.operationId, runnable.id)) + 1;
      if (attempt > runnable.retry.maxAttempts) {
        await this.store.markOperationState(plan.institutionId, plan.operationId, "failed-terminal");
        return { operationId: plan.operationId, state: "failed-terminal", completedStepIds, skippedStepIds, blockedStepId: runnable.id, errorCode: "MAX_ATTEMPTS_EXHAUSTED" };
      }
      if (runnable.requiresExternalChangeApproval) {
        const approved = options.isExternalStepApproved
          ? await options.isExternalStepApproved(runnable.id)
          : options.approvedExternalStepIds?.has(runnable.id) === true;
        if (!approved) {
          await this.store.markOperationState(plan.institutionId, plan.operationId, "failed-retryable");
          return { operationId: plan.operationId, state: "blocked", completedStepIds, skippedStepIds, blockedStepId: runnable.id, errorCode: "EXTERNAL_APPROVAL_REQUIRED" };
        }
      }
      const claim = await this.store.claimStep(plan.institutionId, plan.operationId, runnable, attempt, { workerId, leaseSeconds: Math.max(30, runnable.timeoutSeconds + 15) });
      if (claim === "already-succeeded") {
        completed.add(runnable.id);
        skippedStepIds.push(runnable.id);
        pending.delete(runnable.id);
        continue;
      }
      if (claim === "already-running") {
        await this.store.markOperationState(plan.institutionId, plan.operationId, "failed-retryable");
        return { operationId: plan.operationId, state: "failed-retryable", completedStepIds, skippedStepIds, blockedStepId: runnable.id, errorCode: "STEP_ALREADY_RUNNING" };
      }
      if (claim === "approval-required") {
        await this.store.markOperationState(plan.institutionId, plan.operationId, "failed-retryable");
        return { operationId: plan.operationId, state: "blocked", completedStepIds, skippedStepIds, blockedStepId: runnable.id, errorCode: "EXTERNAL_APPROVAL_REQUIRED" };
      }

      const controller = new AbortController();
      let timeout: ReturnType<typeof setTimeout> | undefined;
      let timedOut = false;
      try {
        const output = await Promise.race([
          this.executor.execute({ plan, step: runnable, context, signal: controller.signal }),
          new Promise<never>((_, reject) => {
            timeout = setTimeout(() => {
              timedOut = true;
              controller.abort(new Error("STEP_TIMEOUT"));
              reject(Object.assign(new Error("Provisioning step exceeded its configured timeout."), { name: "STEP_TIMEOUT" }));
            }, runnable.timeoutSeconds * 1000);
          }),
        ]);
        await this.store.markStepSucceeded(plan.institutionId, plan.operationId, runnable.id, output.outputDigest, workerId);
        completed.add(runnable.id);
        completedStepIds.push(runnable.id);
        pending.delete(runnable.id);
      } catch (error) {
        const errorCode = timedOut ? "STEP_TIMEOUT" : error instanceof Error ? error.name || "STEP_EXECUTION_FAILED" : "STEP_EXECUTION_FAILED";
        const retryable = attempt < runnable.retry.maxAttempts;
        await this.store.markStepFailed(plan.institutionId, plan.operationId, runnable.id, errorCode, retryable, workerId);
        await this.store.markOperationState(plan.institutionId, plan.operationId, retryable ? "failed-retryable" : "failed-terminal");
        return { operationId: plan.operationId, state: retryable ? "failed-retryable" : "failed-terminal", completedStepIds, skippedStepIds, blockedStepId: runnable.id, errorCode };
      } finally {
        if (timeout) clearTimeout(timeout);
      }
    }

    await this.store.markOperationState(plan.institutionId, plan.operationId, "ready");
    return { operationId: plan.operationId, state: "ready", completedStepIds, skippedStepIds };
  }
}
