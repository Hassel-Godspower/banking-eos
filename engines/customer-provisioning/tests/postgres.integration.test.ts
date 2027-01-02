import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Pool } from "pg";
import { PostgresInstitutionConfigurationRegistry, PostgresProvisioningOperationStore, type ProvisioningPgQueryable } from "../src/postgres-store.js";
import { PostgresProvisioningAuditSink } from "../src/postgres-audit.js";
import { computeContentDigest } from "../src/postgres-store.js";
import type { AuditContext, ProvisioningPlan, ProvisioningStep } from "../src/index.js";

const connectionString = process.env.BE001_TEST_DATABASE_URL;
const pool = new Pool({ connectionString });
const db: ProvisioningPgQueryable = {
  async query<Row = Record<string, unknown>>(sql: string, values: readonly unknown[] = []) {
    const result = await pool.query(sql, [...values]);
    return { rows: result.rows as Row[], rowCount: result.rowCount };
  },
};
const cleanup: Array<{ institutionId: string; operationId?: string }> = [];

beforeAll(async () => {
  if (!connectionString) throw new Error("BE001_TEST_DATABASE_URL is required for provisioning PostgreSQL integration tests.");
  const migration = readFileSync(new URL("../migrations/0001_customer_provisioning.sql", import.meta.url), "utf8");
  await pool.query(migration);
  const auditMigration = readFileSync(new URL("../migrations/0002_installer_audit.sql", import.meta.url), "utf8");
  await pool.query(auditMigration);
});
afterAll(async () => {
  for (const item of cleanup) {
    await pool.query("DELETE FROM customer_provisioning.installer_audit_events WHERE institution_id=$1", [item.institutionId]);
    if (item.operationId) {
      await pool.query("DELETE FROM customer_provisioning.provisioning_audit_events WHERE operation_id=$1", [item.operationId]);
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

describe("PostgreSQL customer provisioning persistence", () => {
  it("persists an approved immutable config and atomically claims a step once", async () => {
    const institutionId = `integration-${randomUUID()}`;
    const operationId = `operation-${randomUUID()}`;
    cleanup.push({ institutionId, operationId });
    const registry = new PostgresInstitutionConfigurationRegistry(db);
    const draft = await registry.saveDraft({ institutionId, revision: 1, schemaVersion: "1.0", content: { legalName: "Integration Bank", departments: ["risk", "operations"] }, createdBy: "test-operator" });
    expect(draft.contentDigest).toMatch(/^[a-f0-9]{64}$/);
    const persistedDraft = await registry.getDraft(institutionId, 1);
    expect(persistedDraft).not.toBeNull();
    expect(computeContentDigest(persistedDraft?.content)).toBe(draft.contentDigest);
    const approved = await registry.approve({ institutionId, revision: 1, actorId: "test-approver", approvedAt: new Date().toISOString() });
    expect(approved.approvedBy).toBe("test-approver");
    expect((await registry.getApproved(institutionId, 1))?.ref.contentDigest).toBe(draft.contentDigest);

    const plan: ProvisioningPlan = { operationId, deploymentId: `deployment-${randomUUID()}`, institutionId, configRevision: 1, steps: [step], plannedAt: new Date().toISOString(), requiresApproval: false };
    const context: AuditContext = { actorId: "test-operator", institutionId, correlationId: randomUUID(), occurredAt: new Date().toISOString() };
    const store = new PostgresProvisioningOperationStore(db);
    await store.createOrGet(plan, context);
    await expect(store.claimStep("another-institution", operationId, step, 1)).rejects.toThrow("outside the institution scope");
    const claims = await Promise.all([store.claimStep(institutionId, operationId, step, 1), store.claimStep(institutionId, operationId, step, 1)]);
    expect(claims.sort()).toEqual(["already-running", "claimed"]);
    await store.markStepSucceeded(institutionId, operationId, step.id, "sha256:test-output");
    expect(await store.getStepState(institutionId, operationId, step.id)).toBe("succeeded");
    await store.markOperationState(institutionId, operationId, "ready");
    const status = await store.getStatus(institutionId, operationId);
    expect(status?.state).toBe("ready");
    expect(status?.steps[0]?.state).toBe("succeeded");
  });

  it("refuses to create an operation from an unapproved configuration revision", async () => {
    const institutionId = `integration-${randomUUID()}`;
    const operationId = `operation-${randomUUID()}`;
    cleanup.push({ institutionId, operationId });
    await new PostgresInstitutionConfigurationRegistry(db).saveDraft({ institutionId, revision: 1, schemaVersion: "1.0", content: { legalName: "Unapproved Bank" }, createdBy: "test-operator" });
    const plan: ProvisioningPlan = { operationId, deploymentId: `deployment-${randomUUID()}`, institutionId, configRevision: 1, steps: [step], plannedAt: new Date().toISOString(), requiresApproval: false };
    const context: AuditContext = { actorId: "test-operator", institutionId, correlationId: randomUUID(), occurredAt: new Date().toISOString() };
    await expect(new PostgresProvisioningOperationStore(db).createOrGet(plan, context)).rejects.toThrow("already bound");
  });

  it("persists installer audit events in the customer database", async () => {
    const institutionId = "audit-" + randomUUID();
    cleanup.push({ institutionId });
    const context: AuditContext = { actorId: "customer-admin", institutionId, correlationId: randomUUID(), occurredAt: new Date().toISOString() };
    await new PostgresProvisioningAuditSink(db).record("institution.configuration.draft-saved", context, {
      revision: 1, contentDigest: "f".repeat(64),
    });
    const result = await pool.query(
      "SELECT event_type,actor_id,details->>'revision' AS revision FROM customer_provisioning.installer_audit_events WHERE institution_id=$1",
      [institutionId],
    );
    expect(result.rows[0]).toEqual({ event_type: "institution.configuration.draft-saved", actor_id: "customer-admin", revision: "1" });
  });

});
