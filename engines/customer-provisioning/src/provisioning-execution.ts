import type { AuditContext, AuthorizationBoundary, ProvisioningAuditSink, ProvisioningPlan, ProvisioningStep } from "./index.js";
import type { ProvisioningOperationStore, ProvisioningRunResult, ProvisioningStepExecutor } from "./orchestrator.js";
import { ProvisioningOrchestrator, validateProvisioningPlan } from "./orchestrator.js";

export interface ProvisioningStepHandler {
  /** Exact step ID from the versioned plan. No wildcard or shell-command dispatch is supported. */
  stepId: string;
  execute(input: {
    plan: ProvisioningPlan;
    step: ProvisioningStep;
    context: AuditContext;
    idempotencyKey: string;
    signal: AbortSignal;
  }): Promise<{ outputDigest?: string }>;
}

/** Explicit allowlist dispatcher. Unregistered step IDs fail closed. */
export class RegisteredProvisioningStepExecutor implements ProvisioningStepExecutor {
  private readonly handlers: ReadonlyMap<string, ProvisioningStepHandler>;

  constructor(handlers: readonly ProvisioningStepHandler[]) {
    const registry = new Map<string, ProvisioningStepHandler>();
    for (const handler of handlers) {
      if (!/^[a-z][a-z0-9-]{2,95}$/.test(handler.stepId)) throw new Error("Invalid provisioning handler step ID.");
      if (registry.has(handler.stepId)) throw new Error("Duplicate provisioning handler: " + handler.stepId);
      registry.set(handler.stepId, handler);
    }
    this.handlers = registry;
  }

  async execute(input: { plan: ProvisioningPlan; step: ProvisioningStep; context: AuditContext; signal: AbortSignal }): Promise<{ outputDigest?: string }> {
    const handler = this.handlers.get(input.step.id);
    if (!handler) throw Object.assign(new Error("No approved customer deployment handler is registered for this step."), { name: "STEP_HANDLER_NOT_REGISTERED" });
    if (input.signal.aborted) throw Object.assign(new Error("Provisioning step was cancelled."), { name: "STEP_ABORTED" });
    return handler.execute({
      ...input,
      idempotencyKey: input.step.idempotencyKey,
    });
  }
}

export interface ExternalStepApprovalResolver {
  /** Reads durable customer-approved evidence; never trusts step IDs supplied by the HTTP caller. */
  getApprovedStepIds(input: { institutionId: string; operationId: string }): Promise<ReadonlySet<string>>;
  /** Re-check before each external step is claimed, so revocation blocks not-yet-started work. */
  isStepApproved(input: { institutionId: string; operationId: string; stepId: string }): Promise<boolean>;
}

/** Safe default until a customer approval adapter has been configured. */
export class DenyExternalStepApprovals implements ExternalStepApprovalResolver {
  async getApprovedStepIds(_input: { institutionId: string; operationId: string }): Promise<ReadonlySet<string>> { return new Set(); }
  async isStepApproved(_input: { institutionId: string; operationId: string; stepId: string }): Promise<boolean> { return false; }
}

/**
 * Server-side execution boundary. The caller must supply trusted claims from BE-004.
 * External approval evidence is resolved from the customer's approval store, not request data.
 */
export class ProvisioningExecutionService {
  constructor(
    private readonly operations: ProvisioningOperationStore,
    private readonly authorization: AuthorizationBoundary,
    private readonly approvals: ExternalStepApprovalResolver,
    private readonly orchestrator: ProvisioningOrchestrator,
    private readonly audit: ProvisioningAuditSink,
  ) {}

  async execute(actor: AuditContext, institutionId: string, operationId: string, workerId?: string): Promise<ProvisioningRunResult> {
    if (!actor.actorId.trim() || !actor.correlationId.trim() || actor.institutionId !== institutionId || !institutionId.trim()) {
      throw new Error("Trusted actor and matching institution scope are required.");
    }
    if (!/^[A-Za-z0-9_-]{8,128}$/.test(operationId)) throw new Error("Invalid operation ID.");
    await this.authorization.assertAllowed({
      actorId: actor.actorId, institutionId, action: "institution.provisioning.execute", resourceId: operationId,
    });
    const plan = await this.operations.getPlan(institutionId, operationId);
    if (!plan) throw new Error("Provisioning plan was not found in the authorized institution scope.");
    const errors = validateProvisioningPlan(plan);
    if (errors.length) throw new Error("Stored provisioning plan is invalid: " + errors.join("; "));
    const approvedExternalStepIds = await this.approvals.getApprovedStepIds({ institutionId, operationId });
    const externalStepIds = new Set(plan.steps.filter(step => step.requiresExternalChangeApproval).map(step => step.id));
    for (const approvedId of approvedExternalStepIds) {
      if (!externalStepIds.has(approvedId)) throw new Error("Approval store returned a step outside the external-change plan.");
    }
    const result = await this.orchestrator.run(plan, actor, {
      approvedExternalStepIds,
      isExternalStepApproved: stepId => this.approvals.isStepApproved({ institutionId, operationId, stepId }),
      ...(workerId ? { workerId } : {}),
    });
    await this.audit.record("institution.provisioning.execution-finished", actor, {
      operationId, state: result.state, completedSteps: result.completedStepIds.length,
      skippedSteps: result.skippedStepIds.length,
      blockedStepId: result.blockedStepId ?? null,
      errorCode: result.errorCode ?? null,
    });
    return result;
  }
}
