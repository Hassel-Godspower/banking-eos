import { createHash } from "node:crypto";
import type { AuditContext, InstitutionConfigurationRef, ProvisioningPlan, ProvisioningStep } from "./index.js";
import type { ProvisioningOperationStore, ProvisioningOperationStatus, StepClaim } from "./orchestrator.js";

export interface ProvisioningQueryResult<Row = Record<string, unknown>> {
  rows: Row[];
  rowCount: number | null;
}
export interface ProvisioningPgQueryable {
  query<Row = Record<string, unknown>>(sql: string, values?: readonly unknown[]): Promise<ProvisioningQueryResult<Row>>;
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(item => item === undefined ? "null" : canonicalJson(item)).join(",") + "]";
  if (value !== null && typeof value === "object") {
    const object = value as Record<string, unknown>;
    return "{" + Object.keys(object).filter(key => object[key] !== undefined).sort()
      .map(key => JSON.stringify(key) + ":" + canonicalJson(object[key])).join(",") + "}";
  }
  return JSON.stringify(value) ?? "null";
}
export const computeContentDigest = (value: unknown): string =>
  createHash("sha256").update(canonicalJson(value), "utf8").digest("hex");
const digest = (value: unknown): string =>
  createHash("sha256").update(canonicalJson(value), "utf8").digest("hex");
const legacyDigest = (value: unknown): string =>
  createHash("sha256").update(JSON.stringify(value), "utf8").digest("hex");

type OperationRow = { plan_digest: string; institution_id: string };
type StepRow = { state: "pending" | "running" | "succeeded" | "failed-retryable" | "failed-terminal" };

export interface InstitutionConfigurationDraftRef {
  institutionId: string;
  revision: number;
  contentDigest: string;
  schemaVersion: string;
}

export interface InstitutionConfigurationRegistry {
  saveDraft(input: {
    institutionId: string; revision: number; schemaVersion: string; content: unknown; createdBy: string;
  }): Promise<InstitutionConfigurationDraftRef>;
  getDraft(institutionId: string, revision: number): Promise<{ content: unknown; contentDigest: string; schemaVersion: string } | null>;
  approve(input: { institutionId: string; revision: number; actorId: string; approvedAt: string }): Promise<InstitutionConfigurationRef>;
  getApproved(institutionId: string, revision: number): Promise<{ ref: InstitutionConfigurationRef; content: unknown } | null>;
}

/** Immutable, digest-addressed institution configuration revisions. */
export class PostgresInstitutionConfigurationRegistry implements InstitutionConfigurationRegistry {
  constructor(private readonly db: ProvisioningPgQueryable) {}

  async saveDraft(input: {
    institutionId: string; revision: number; schemaVersion: string; content: unknown; createdBy: string;
  }): Promise<InstitutionConfigurationDraftRef> {
    if (!input.institutionId.trim() || !input.createdBy.trim() || !Number.isInteger(input.revision) || input.revision < 1) {
      throw new Error("A valid institution, creator and positive revision are required.");
    }
    const contentDigest = computeContentDigest(input.content);
    await this.db.query(
      `INSERT INTO customer_provisioning.institution_config_revisions
       (institution_id,revision,schema_version,content,content_digest,status,created_by)
       VALUES ($1,$2,$3,$4::jsonb,$5,'draft',$6)`,
      [input.institutionId, input.revision, input.schemaVersion, JSON.stringify(input.content), contentDigest, input.createdBy],
    );
    return { institutionId: input.institutionId, revision: input.revision, contentDigest, schemaVersion: input.schemaVersion };
  }

  async getDraft(institutionId: string, revision: number): Promise<{ content: unknown; contentDigest: string; schemaVersion: string } | null> {
    const result = await this.db.query<{ content: unknown; content_digest: string; schema_version: string }>(
      `SELECT content,content_digest,schema_version FROM customer_provisioning.institution_config_revisions
       WHERE institution_id=$1 AND revision=$2 AND status='draft'`,
      [institutionId, revision],
    );
    const row = result.rows[0];
    return row ? { content: row.content, contentDigest: row.content_digest, schemaVersion: row.schema_version } : null;
  }

  async approve(input: { institutionId: string; revision: number; actorId: string; approvedAt: string }): Promise<InstitutionConfigurationRef> {
    if (!input.actorId.trim() || !Number.isFinite(Date.parse(input.approvedAt))) throw new Error("A valid approver and timestamp are required.");
    const result = await this.db.query<{ content_digest: string; schema_version: string }>(
      `UPDATE customer_provisioning.institution_config_revisions
       SET status='approved',approved_by=$3,approved_at=$4
       WHERE institution_id=$1 AND revision=$2 AND status='draft'
       RETURNING content_digest,schema_version`,
      [input.institutionId, input.revision, input.actorId, input.approvedAt],
    );
    const row = result.rows[0];
    if (!row) throw new Error("Only an existing draft configuration revision can be approved.");
    return {
      institutionId: input.institutionId, revision: input.revision, contentDigest: row.content_digest,
      schemaVersion: row.schema_version, approvedBy: input.actorId, approvedAt: input.approvedAt,
    };
  }

  async getApproved(institutionId: string, revision: number): Promise<{ ref: InstitutionConfigurationRef; content: unknown } | null> {
    const result = await this.db.query<{
      content: unknown; content_digest: string; schema_version: string; approved_by: string; approved_at: Date | string;
    }>(
      `SELECT content,content_digest,schema_version,approved_by,approved_at
       FROM customer_provisioning.institution_config_revisions
       WHERE institution_id=$1 AND revision=$2 AND status='approved'`,
      [institutionId, revision],
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      content: row.content,
      ref: {
        institutionId, revision, contentDigest: row.content_digest, schemaVersion: row.schema_version,
        approvedBy: row.approved_by,
        approvedAt: row.approved_at instanceof Date ? row.approved_at.toISOString() : new Date(row.approved_at).toISOString(),
      },
    };
  }
}

/**
 * Durable operation store. claimStep uses one conditional UPDATE as the concurrency
 * boundary; callers must use an external idempotency key when a step talks to a provider.
 */
export class PostgresProvisioningOperationStore implements ProvisioningOperationStore {
  constructor(private readonly db: ProvisioningPgQueryable) {}

  async getStatus(institutionId: string, operationId: string): Promise<ProvisioningOperationStatus | null> {
    const operation = await this.db.query<{
      operation_id: string; institution_id: string; config_revision: number; state: ProvisioningOperationStatus["state"];
      created_at: Date | string; updated_at: Date | string;
    }>(
      `SELECT operation_id,institution_id,config_revision,state,created_at,updated_at
       FROM customer_provisioning.provisioning_operations
       WHERE operation_id=$1 AND institution_id=$2`,
      [operationId, institutionId],
    );
    const row = operation.rows[0];
    if (!row) return null;
    const steps = await this.db.query<{
      step_id: string; state: ProvisioningOperationStatus["steps"][number]["state"];
      attempt_count: number; error_code: string | null; updated_at: Date | string;
      lease_owner: string | null; lease_expires_at: Date | string | null;
    }>(
      `SELECT s.step_id,s.state,s.attempt_count,s.error_code,s.updated_at,s.lease_owner,s.lease_expires_at
       FROM customer_provisioning.provisioning_steps s
       JOIN customer_provisioning.provisioning_operations o ON o.operation_id=s.operation_id
       WHERE s.operation_id=$1 AND o.institution_id=$2 ORDER BY s.step_id`,
      [operationId, institutionId],
    );
    const iso = (value: Date | string) => value instanceof Date ? value.toISOString() : new Date(value).toISOString();
    return {
      operationId: row.operation_id, institutionId: row.institution_id, configRevision: Number(row.config_revision),
      state: row.state, createdAt: iso(row.created_at), updatedAt: iso(row.updated_at),
      steps: steps.rows.map(step => ({
        stepId: step.step_id, state: step.state, attemptCount: Number(step.attempt_count),
        ...(step.error_code ? { errorCode: step.error_code } : {}), updatedAt: iso(step.updated_at),
        ...(step.lease_owner ? { leaseOwner: step.lease_owner } : {}),
        ...(step.lease_expires_at ? { leaseExpiresAt: iso(step.lease_expires_at) } : {}),
      })),
    };
  }

  async getPlan(institutionId: string, operationId: string): Promise<ProvisioningPlan | null> {
    const result = await this.db.query<{ plan: ProvisioningPlan; plan_digest: string; institution_id: string }>(
      `SELECT plan,btrim(plan_digest) AS plan_digest,institution_id
       FROM customer_provisioning.provisioning_operations
       WHERE operation_id=$1 AND institution_id=$2`,
      [operationId, institutionId],
    );
    const row = result.rows[0];
    if (!row) return null;
    const plan = typeof row.plan === "string" ? JSON.parse(row.plan) as ProvisioningPlan : row.plan;
    if (row.institution_id !== institutionId || plan.institutionId !== institutionId ||
        plan.operationId !== operationId || (digest(plan) !== row.plan_digest && legacyDigest(plan) !== row.plan_digest)) {
      throw new Error("Stored provisioning plan integrity or institution scope check failed.");
    }
    return plan;
  }

  async createOrGet(plan: ProvisioningPlan, context: AuditContext): Promise<void> {
    if (context.institutionId !== plan.institutionId) throw new Error("Institution scope mismatch.");
    const planDigest = digest(plan);
    // One statement makes operation creation, step creation and initial audit atomic.
    const result = await this.db.query<OperationRow>(
      `WITH inserted_operation AS (
         INSERT INTO customer_provisioning.provisioning_operations
         (operation_id,deployment_id,institution_id,config_revision,plan_digest,plan,state,created_by,correlation_id)
         SELECT $1,$2,$3,$4,$5,$6::jsonb,'provisioning',$7,$8
         WHERE EXISTS (SELECT 1 FROM customer_provisioning.institution_config_revisions
                       WHERE institution_id=$3 AND revision=$4 AND status='approved')
         ON CONFLICT (operation_id) DO NOTHING
         RETURNING operation_id,plan_digest,institution_id
       ), inserted_steps AS (
         INSERT INTO customer_provisioning.provisioning_steps
         (operation_id,institution_id,step_id,idempotency_key,state)
         SELECT io.operation_id, io.institution_id, step.id, step."idempotencyKey", 'pending'
         FROM inserted_operation io
         CROSS JOIN LATERAL jsonb_to_recordset($6::jsonb -> 'steps') AS step(id text, "idempotencyKey" text)
         RETURNING step_id
       ), inserted_audit AS (
         INSERT INTO customer_provisioning.provisioning_audit_events
         (operation_id,institution_id,actor_id,correlation_id,event_type,details,occurred_at)
         SELECT operation_id,$3,$7,$8,'operation.initialized',jsonb_build_object('planDigest',$5),$9
         FROM inserted_operation
         RETURNING event_id
       )
       SELECT btrim(plan_digest) AS plan_digest,institution_id
       FROM inserted_operation`,
      [plan.operationId, plan.deploymentId, plan.institutionId, plan.configRevision, planDigest, JSON.stringify(plan), context.actorId, context.correlationId, context.occurredAt],
    );
    // Data-modifying CTEs share one statement snapshot: the inserted row must be
    // read from RETURNING, not from the base table. If another request won the
    // operation_id conflict, perform a separate scoped read after that statement.
    const row = result.rows[0] ?? (await this.db.query<OperationRow>(
      `SELECT btrim(plan_digest) AS plan_digest,institution_id
       FROM customer_provisioning.provisioning_operations WHERE operation_id=$1`,
      [plan.operationId],
    )).rows[0];
    if (!row || row.institution_id !== plan.institutionId || row.plan_digest !== planDigest) {
      throw new Error("Operation ID is already bound to a different institution or plan.");
    }
  }

  async claimStep(institutionId: string, operationId: string, step: ProvisioningStep, attempt: number, lease: { workerId: string; leaseSeconds: number }): Promise<StepClaim> {
    if (!lease.workerId.trim() || !Number.isInteger(lease.leaseSeconds) || lease.leaseSeconds < 1 || lease.leaseSeconds > 7200) {
      throw new Error("A worker identity and bounded lease duration are required.");
    }
    const claimed = await this.db.query(
      `UPDATE customer_provisioning.provisioning_steps
       SET state='running',attempt_count=$4,started_at=now(),updated_at=now(),error_code=NULL,
           lease_owner=$5,lease_expires_at=now()+($6::text || ' seconds')::interval,heartbeat_at=now()
       WHERE operation_id=$1 AND step_id=$3
         AND (state IN ('pending','failed-retryable') OR (state='running' AND lease_expires_at <= now()))
         AND attempt_count = $4 - 1
         AND EXISTS (SELECT 1 FROM customer_provisioning.provisioning_operations o
                     WHERE o.operation_id=$1 AND o.institution_id=$2)
         AND ($7::boolean = false OR EXISTS (
           SELECT 1 FROM customer_provisioning.provisioning_step_approvals a
           WHERE a.institution_id=$2 AND a.operation_id=$1 AND a.step_id=$3 AND a.status='approved'
         ))`,
      [operationId, institutionId, step.id, attempt, lease.workerId, lease.leaseSeconds, step.requiresExternalChangeApproval],
    );
    if ((claimed.rowCount ?? 0) > 0) return "claimed";
    const current = await this.db.query<StepRow & { approval_active: boolean }>(
      `SELECT s.state, EXISTS (
         SELECT 1 FROM customer_provisioning.provisioning_step_approvals a
         WHERE a.institution_id=$2 AND a.operation_id=$1 AND a.step_id=$3 AND a.status='approved'
       ) AS approval_active
       FROM customer_provisioning.provisioning_steps s
       JOIN customer_provisioning.provisioning_operations o ON o.operation_id=s.operation_id
       WHERE s.operation_id=$1 AND o.institution_id=$2 AND s.step_id=$3`,
      [operationId, institutionId, step.id],
    );
    if (!current.rows[0]) throw new Error("Provisioning operation is outside the institution scope or does not exist.");
    if (current.rows[0].state === "succeeded") return "already-succeeded";
    if (step.requiresExternalChangeApproval && current.rows[0].state !== "running" && !current.rows[0].approval_active) return "approval-required";
    return "already-running";
  }

  async markStepSucceeded(institutionId: string, operationId: string, stepId: string, outputDigest: string | undefined, workerId: string): Promise<void> {
    const result = await this.db.query(
      `UPDATE customer_provisioning.provisioning_steps
       SET state='succeeded',output_digest=$4,error_code=NULL,completed_at=now(),updated_at=now(),
           lease_owner=NULL,lease_expires_at=NULL
       WHERE operation_id=$1 AND step_id=$3 AND state='running' AND lease_owner=$5
         AND EXISTS (SELECT 1 FROM customer_provisioning.provisioning_operations o
                     WHERE o.operation_id=$1 AND o.institution_id=$2)`,
      [operationId, institutionId, stepId, outputDigest ?? null, workerId],
    );
    if ((result.rowCount ?? 0) !== 1) throw new Error("Step success transition lost its running claim.");
  }

  async markStepFailed(institutionId: string, operationId: string, stepId: string, errorCode: string, retryable: boolean, workerId: string): Promise<void> {
    const result = await this.db.query(
      `UPDATE customer_provisioning.provisioning_steps
       SET state=$4,error_code=$5,completed_at=now(),updated_at=now(),lease_owner=NULL,lease_expires_at=NULL
       WHERE operation_id=$1 AND step_id=$3 AND state='running' AND lease_owner=$6
         AND EXISTS (SELECT 1 FROM customer_provisioning.provisioning_operations o
                     WHERE o.operation_id=$1 AND o.institution_id=$2)`,
      [operationId, institutionId, stepId, retryable ? "failed-retryable" : "failed-terminal", errorCode.slice(0, 120), workerId],
    );
    if ((result.rowCount ?? 0) !== 1) throw new Error("Step failure transition lost its running claim.");
  }

  async markOperationState(institutionId: string, operationId: string, state: "provisioning" | "ready" | "failed-retryable" | "failed-terminal"): Promise<void> {
    const result = await this.db.query(
      "UPDATE customer_provisioning.provisioning_operations SET state=$3,updated_at=now() WHERE operation_id=$1 AND institution_id=$2",
      [operationId, institutionId, state],
    );
    if ((result.rowCount ?? 0) !== 1) throw new Error("Provisioning operation does not exist.");
  }

  async getStepState(institutionId: string, operationId: string, stepId: string): Promise<StepRow["state"]> {
    const result = await this.db.query<StepRow>(
      `SELECT s.state FROM customer_provisioning.provisioning_steps s
       JOIN customer_provisioning.provisioning_operations o ON o.operation_id=s.operation_id
       WHERE s.operation_id=$1 AND o.institution_id=$2 AND s.step_id=$3`,
      [operationId, institutionId, stepId],
    );
    if (!result.rows[0]) throw new Error("Provisioning step does not exist.");
    return result.rows[0].state;
  }

  async getStepAttemptCount(institutionId: string, operationId: string, stepId: string): Promise<number> {
    const result = await this.db.query<{ attempt_count: number }>(
      `SELECT s.attempt_count FROM customer_provisioning.provisioning_steps s
       JOIN customer_provisioning.provisioning_operations o ON o.operation_id=s.operation_id
       WHERE s.operation_id=$1 AND o.institution_id=$2 AND s.step_id=$3`,
      [operationId, institutionId, stepId],
    );
    if (!result.rows[0]) throw new Error("Provisioning step does not exist in the institution scope.");
    return Number(result.rows[0].attempt_count);
  }

  private async audit(operationId: string, context: AuditContext, eventType: string, details: Record<string, string>): Promise<void> {
    await this.db.query(
      `INSERT INTO customer_provisioning.provisioning_audit_events
       (operation_id,institution_id,actor_id,correlation_id,event_type,details,occurred_at)
       VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7)`,
      [operationId, context.institutionId, context.actorId, context.correlationId, eventType, JSON.stringify(details), context.occurredAt],
    );
  }
}
