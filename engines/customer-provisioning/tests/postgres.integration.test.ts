import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Pool } from "pg";
import { PostgresProvisioningDatabase, type ProvisioningPgPool } from "../src/postgres-database.js";
import { PostgresInstitutionConfigurationRegistry, PostgresProvisioningOperationStore, computeContentDigest } from "../src/postgres-store.js";
import { PostgresProvisioningAuditSink } from "../src/postgres-audit.js";
import { PostgresExternalStepApprovalStore, DurableExternalStepApprovalService } from "../src/external-approvals.js";
import type { AuditContext, ProvisioningPlan, ProvisioningStep } from "../src/index.js";

const connectionString = process.env.BE001_TEST_DATABASE_URL;
const pool = new Pool({ connectionString });
const pgPool: ProvisioningPgPool = {
  async query<Row = Record<string, unknown>>(sql: string, values: readonly unknown[] = []) {
    const result = await pool.query(sql, [...values]);
    return { rows: result.rows as Row[], rowCount: result.rowCount };
  },
  async connect() {
    const client = await pool.connect();
    return {
      async query<Row = Record<string, unknown>>(sql: string, values: readonly unknown[] = []) {
        const result = await client.query(sql, [...values]);
        return { rows: result.rows as Row[], rowCount: result.rowCount };
      },
      release: () => client.release(),
    };
  },
};
const db = new PostgresProvisioningDatabase(pgPool, { databaseRole: "banking_eos_test_runtime" });
const cleanup: Array<{ institutionId: string; operationId?: string }> = [];

beforeAll(async () => {
  if (!connectionString) throw new Error("BE001_TEST_DATABASE_URL is required for provisioning PostgreSQL integration tests.");
  for (const migrationPath of [
    "../migrations/0001_customer_provisioning.sql",
    "../migrations/0002_installer_audit.sql",
    "../migrations/0003_institution_scope_rls.sql",
    "../migrations/0004_provisioning_worker_leases.sql",
    "../migrations/0005_local_institution_provisioning.sql",
    "../migrations/0006_external_step_approvals.sql",
  ]) {
    const migration = readFileSync(new URL(migrationPath, import.meta.url), "utf8");
    await pool.query(migration);
  }
  await pool.query(`DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='banking_eos_test_runtime') THEN
      CREATE ROLE banking_eos_test_runtime NOLOGIN;
    END IF;
  END $$`);
  await pool.query("GRANT USAGE ON SCHEMA customer_provisioning TO banking_eos_test_runtime");
  await pool.query("GRANT SELECT,INSERT,UPDATE ON ALL TABLES IN SCHEMA customer_provisioning TO banking_eos_test_runtime");
  await pool.query("GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA customer_provisioning TO banking_eos_test_runtime");
});
afterAll(async () => {
  for (const item of cleanup) {
    await pool.query("DELETE FROM customer_provisioning.installer_audit_events WHERE institution_id=$1", [item.institutionId]);
    if (item.operationId) {
      await pool.query("DELETE FROM customer_provisioning.provisioning_audit_events WHERE operation_id=$1", [item.operationId]);
      await pool.query("DELETE FROM customer_provisioning.provisioning_step_approvals WHERE operation_id=$1", [item.operationId]);
      await pool.query("DELETE FROM customer_provisioning.provisioning_steps WHERE operation_id=$1", [item.operationId]);
      await pool.query("DELETE FROM customer_provisioning.provisioning_operations WHERE operation_id=$1", [item.operationId]);
    }
    await pool.query("DELETE FROM customer_provisioning.institution_config_revisions WHERE institution_id=$1", [item.institutionId]);
  }
  await pool.end();
});

const step: ProvisioningStep = {
  id: "create-institution-schema", idempotencyKey: "schema-init-v1", description: "Create institution schema",
  dependsOn: [], requiresExternalChangeApproval: false, timeoutSeconds: 60, retry: { maxAttempts: 3, backoffSeconds: [1, 2] },
};

describe("PostgreSQL customer provisioning persistence and tenant isolation", () => {
  it("persists approved configuration, atomically claims steps and reads operation status", async () => {
    const institutionId = "integration-" + randomUUID();
    const operationId = "operation-" + randomUUID();
    cleanup.push({ institutionId, operationId });
    const registry = new PostgresInstitutionConfigurationRegistry(db);
    const store = new PostgresProvisioningOperationStore(db);
    let draftDigest = "";
    const context: AuditContext = { actorId: "test-operator", institutionId, correlationId: randomUUID(), occurredAt: new Date().toISOString() };

    await db.runInInstitutionScope(institutionId, async () => {
      const draft = await registry.saveDraft({ institutionId, revision: 1, schemaVersion: "1.0", content: { legalName: "Integration Bank", departments: ["risk", "operations"] }, createdBy: "test-operator" });
      draftDigest = draft.contentDigest;
      expect(draftDigest).toMatch(/^[a-f0-9]{64}$/);
      const persistedDraft = await registry.getDraft(institutionId, 1);
      expect(persistedDraft).not.toBeNull();
      expect(persistedDraft?.contentDigest).toBe(draftDigest);
      expect(computeContentDigest(persistedDraft?.content)).toBe(draftDigest);
      const approved = await registry.approve({ institutionId, revision: 1, actorId: "test-approver", approvedAt: new Date().toISOString() });
      expect(approved.approvedBy).toBe("test-approver");
      expect((await registry.getApproved(institutionId, 1))?.ref.contentDigest).toBe(draftDigest);
      const plan: ProvisioningPlan = { operationId, deploymentId: "deployment-" + randomUUID(), institutionId, configRevision: 1, steps: [step, { ...step, id: "recovery-step", idempotencyKey: "recovery-key-v1" }], plannedAt: new Date().toISOString(), requiresApproval: false };
      await store.createOrGet(plan, context);
      expect(await store.getPlan(institutionId, operationId)).toEqual(plan);
      await expect(store.claimStep("another-institution", operationId, step, 1, { workerId: "wrong-tenant-worker", leaseSeconds: 30 })).rejects.toThrow("outside the institution scope");
    });

    const claims = await Promise.all([
      db.runInInstitutionScope(institutionId, () => store.claimStep(institutionId, operationId, step, 1, { workerId: "worker-a", leaseSeconds: 30 })),
      db.runInInstitutionScope(institutionId, () => store.claimStep(institutionId, operationId, step, 1, { workerId: "worker-b", leaseSeconds: 30 })),
    ]);
    expect([...claims].sort()).toEqual(["already-running", "claimed"]);
    const claimOwner = claims[0] === "claimed" ? "worker-a" : "worker-b";
    await db.runInInstitutionScope(institutionId, async () => {
      await store.markStepSucceeded(institutionId, operationId, step.id, "sha256:test-output", claimOwner);
      expect(await store.getStepState(institutionId, operationId, step.id)).toBe("succeeded");
      const recoveryStep = { ...step, id: "recovery-step", idempotencyKey: "recovery-key-v1" };
      expect(await store.claimStep(institutionId, operationId, recoveryStep, 1, { workerId: "worker-a", leaseSeconds: 1 })).toBe("claimed");
    });
    await new Promise(resolve => setTimeout(resolve, 1100));
    await db.runInInstitutionScope(institutionId, async () => {
      const recoveryStep = { ...step, id: "recovery-step", idempotencyKey: "recovery-key-v1" };
      expect(await store.claimStep(institutionId, operationId, recoveryStep, 2, { workerId: "worker-b", leaseSeconds: 30 })).toBe("claimed");
      await expect(store.markStepSucceeded(institutionId, operationId, recoveryStep.id, "sha256:stale", "worker-a")).rejects.toThrow("lost its running claim");
      await store.markStepSucceeded(institutionId, operationId, recoveryStep.id, "sha256:recovered", "worker-b");
      await store.markOperationState(institutionId, operationId, "ready");
      const status = await store.getStatus(institutionId, operationId);
      expect(status?.state).toBe("ready");
      expect(status?.steps.every(item => item.state === "succeeded")).toBe(true);
    });
  });

  it("refuses to create an operation from an unapproved configuration revision", async () => {
    const institutionId = "integration-" + randomUUID();
    const operationId = "operation-" + randomUUID();
    cleanup.push({ institutionId, operationId });
    const registry = new PostgresInstitutionConfigurationRegistry(db);
    const store = new PostgresProvisioningOperationStore(db);
    await db.runInInstitutionScope(institutionId, async () => {
      await registry.saveDraft({ institutionId, revision: 1, schemaVersion: "1.0", content: { legalName: "Unapproved Bank" }, createdBy: "test-operator" });
      const plan: ProvisioningPlan = { operationId, deploymentId: "deployment-" + randomUUID(), institutionId, configRevision: 1, steps: [step], plannedAt: new Date().toISOString(), requiresApproval: false };
      const context: AuditContext = { actorId: "test-operator", institutionId, correlationId: randomUUID(), occurredAt: new Date().toISOString() };
      await expect(store.createOrGet(plan, context)).rejects.toThrow("already bound");
    });
  });

  it("persists installer audit events in the customer database", async () => {
    const institutionId = "audit-" + randomUUID();
    cleanup.push({ institutionId });
    const context: AuditContext = { actorId: "customer-admin", institutionId, correlationId: randomUUID(), occurredAt: new Date().toISOString() };
    await db.runInInstitutionScope(institutionId, () => new PostgresProvisioningAuditSink(db).record("institution.configuration.draft-saved", context, {
      revision: 1, contentDigest: "f".repeat(64),
    }));
    const result = await pool.query(
      "SELECT event_type,actor_id,details->>'revision' AS revision FROM customer_provisioning.installer_audit_events WHERE institution_id=$1",
      [institutionId],
    );
    expect(result.rows[0]).toEqual({ event_type: "institution.configuration.draft-saved", actor_id: "customer-admin", revision: "1" });
  });

  it("enforces PostgreSQL row-level isolation between institutions", async () => {
    const institutionA = "tenant-a-" + randomUUID();
    const institutionB = "tenant-b-" + randomUUID();
    const operationB = "operation-" + randomUUID();
    cleanup.push({ institutionId: institutionA }, { institutionId: institutionB, operationId: operationB });
    const registry = new PostgresInstitutionConfigurationRegistry(db);
    const store = new PostgresProvisioningOperationStore(db);
    await db.runInInstitutionScope(institutionB, async () => {
      await registry.saveDraft({ institutionId: institutionB, revision: 1, schemaVersion: "1.0", content: { legalName: "Tenant B" }, createdBy: "tenant-b-admin" });
      await registry.approve({ institutionId: institutionB, revision: 1, actorId: "tenant-b-admin", approvedAt: new Date().toISOString() });
      const plan: ProvisioningPlan = { operationId: operationB, deploymentId: "deployment-" + randomUUID(), institutionId: institutionB, configRevision: 1, steps: [step], plannedAt: new Date().toISOString(), requiresApproval: false };
      const context: AuditContext = { actorId: "tenant-b-admin", institutionId: institutionB, correlationId: randomUUID(), occurredAt: new Date().toISOString() };
      await store.createOrGet(plan, context);
    });
    await db.runInInstitutionScope(institutionA, async () => {
      expect(await registry.getApproved(institutionB, 1)).toBeNull();
      expect(await store.getStatus(institutionA, operationB)).toBeNull();
    });
    await expect(db.runInInstitutionScope(institutionA, () => registry.saveDraft({
      institutionId: institutionB, revision: 2, schemaVersion: "1.0", content: { legalName: "Cross Tenant Write" }, createdBy: "tenant-a-admin",
    }))).rejects.toThrow(/row-level security policy/);
    await expect(db.runInInstitutionScope(institutionA, () => new PostgresProvisioningAuditSink(db).record("cross-tenant.audit", {
      actorId: "tenant-a-admin", institutionId: institutionB, correlationId: randomUUID(), occurredAt: new Date().toISOString(),
    }, {}))).rejects.toThrow(/row-level security policy/);
  });
  it("persists, scopes and revokes external-step approvals in PostgreSQL", async () => {
    const institutionId = "approval-" + randomUUID();
    const operationId = "operation-" + randomUUID();
    cleanup.push({ institutionId, operationId });
    const registry = new PostgresInstitutionConfigurationRegistry(db);
    const operations = new PostgresProvisioningOperationStore(db);
    const audit = new PostgresProvisioningAuditSink(db);
    const context: AuditContext = { actorId: "approval-admin", institutionId, correlationId: randomUUID(), occurredAt: new Date().toISOString() };
    const externalStep: ProvisioningStep = { ...step, id: "register-customer-idp", idempotencyKey: "idp:" + randomUUID(), requiresExternalChangeApproval: true };
    const plan: ProvisioningPlan = { operationId, deploymentId: "deployment-" + randomUUID(), institutionId, configRevision: 1, steps: [step, externalStep], plannedAt: new Date().toISOString(), requiresApproval: true };
    await db.runInInstitutionScope(institutionId, async () => {
      await registry.saveDraft({ institutionId, revision: 1, schemaVersion: "1.0", content: { legalName: "Approval Test Bank" }, createdBy: context.actorId });
      await registry.approve({ institutionId, revision: 1, actorId: context.actorId, approvedAt: context.occurredAt });
      await operations.createOrGet(plan, context);
      const authorization = { assertAllowed: async () => {} };
      const store = new PostgresExternalStepApprovalStore(db);
      const approvals = new DurableExternalStepApprovalService(db, operations, authorization, audit, store);
      const created = await approvals.approve(context, institutionId, operationId, [externalStep.id]);
      expect(created[0]?.status).toBe("approved");
      expect(await store.getApprovedStepIds({ institutionId, operationId })).toEqual(new Set([externalStep.id]));
      const crossTenant = await db.runInInstitutionScope("different-institution-" + randomUUID(), () => store.getApprovedStepIds({ institutionId, operationId }));
      expect(crossTenant).toEqual(new Set());
      const revoked = await approvals.revoke(context, institutionId, operationId, [externalStep.id]);
      expect(revoked[0]?.status).toBe("revoked");
      expect(await store.getApprovedStepIds({ institutionId, operationId })).toEqual(new Set());
      expect(await operations.claimStep(institutionId, operationId, externalStep, 1, { workerId: "worker-after-revoke", leaseSeconds: 30 })).toBe("approval-required");
      expect(await operations.getStepState(institutionId, operationId, externalStep.id)).toBe("pending");
      expect((await approvals.list(context, institutionId, operationId))[0]?.status).toBe("revoked");
    });
  });

});
