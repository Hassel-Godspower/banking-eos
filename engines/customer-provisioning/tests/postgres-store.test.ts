import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { PostgresProvisioningOperationStore, PostgresInstitutionConfigurationRegistry, type ProvisioningPgQueryable, type ProvisioningQueryResult } from "../src/postgres-store.js";
import type { AuditContext, ProvisioningPlan } from "../src/index.js";

class FakeDb implements ProvisioningPgQueryable {
  calls: Array<{ sql: string; values: readonly unknown[] }> = [];
  response: (sql: string, values: readonly unknown[]) => ProvisioningQueryResult<any> = () => ({ rows: [], rowCount: 1 });
  async query<Row = Record<string, unknown>>(sql: string, values: readonly unknown[] = []): Promise<ProvisioningQueryResult<Row>> {
    this.calls.push({ sql, values });
    return this.response(sql, values) as ProvisioningQueryResult<Row>;
  }
}

const plan: ProvisioningPlan = {
  operationId: "op-1", deploymentId: "dep-1", institutionId: "bank-1", configRevision: 2,
  steps: [{ id: "schema", idempotencyKey: "schema-v1", description: "Create schema", dependsOn: [], requiresExternalChangeApproval: false, timeoutSeconds: 30, retry: { maxAttempts: 2, backoffSeconds: [1] } }],
  plannedAt: "2027-01-02T10:00:00.000Z", requiresApproval: false,
};
const context: AuditContext = { actorId: "operator-1", institutionId: "bank-1", correlationId: "corr-1", occurredAt: "2027-01-02T10:00:00.000Z" };

describe("PostgreSQL provisioning adapters", () => {
  it("creates operation, steps and initial audit in one atomic SQL statement", async () => {
    const db = new FakeDb();
    const planDigest = createHash("sha256").update(JSON.stringify(plan), "utf8").digest("hex");
    db.response = () => ({ rows: [{ plan_digest: planDigest, institution_id: "bank-1" }], rowCount: 1 });
    await new PostgresProvisioningOperationStore(db).createOrGet(plan, context);
    expect(db.calls).toHaveLength(1);
    expect(db.calls[0]!.sql).toContain("inserted_steps AS");
    expect(db.calls[0]!.sql).toContain('step."idempotencyKey"');
    expect(db.calls[0]!.sql).toContain('AS step(id text, "idempotencyKey" text)');
    expect(db.calls[0]!.sql).toContain("inserted_audit AS");
    expect(db.calls[0]!.sql).toContain("btrim(plan_digest) AS plan_digest");
  });

  it("rejects operation reuse across institution or changed plan", async () => {
    const db = new FakeDb();
    db.response = () => ({ rows: [{ plan_digest: "different", institution_id: "bank-1" }], rowCount: 0 });
    await expect(new PostgresProvisioningOperationStore(db).createOrGet(plan, context)).rejects.toThrow("already bound");
  });

  it("approves only a draft revision and returns the database digest", async () => {
    const db = new FakeDb();
    db.response = () => ({ rows: [{ content_digest: "a".repeat(64), schema_version: "1.0" }], rowCount: 1 });
    const approved = await new PostgresInstitutionConfigurationRegistry(db).approve({ institutionId: "bank-1", revision: 2, actorId: "operator-1", approvedAt: "2027-01-02T10:00:00.000Z" });
    expect(approved.approvedBy).toBe("operator-1");
    expect(db.calls[0]!.sql).toContain("status='draft'");
  });

  it("fails closed when the revision cannot be approved", async () => {
    const db = new FakeDb();
    await expect(new PostgresInstitutionConfigurationRegistry(db).approve({ institutionId: "bank-1", revision: 2, actorId: "operator-1", approvedAt: "2027-01-02T10:00:00.000Z" })).rejects.toThrow("Only an existing draft");
  });
});
