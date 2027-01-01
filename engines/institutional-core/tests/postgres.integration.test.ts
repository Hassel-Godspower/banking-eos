import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { Pool } from "pg";
import { runMigrations } from "../src/migration-runner.js";

const databaseUrl = process.env.BE001_TEST_DATABASE_URL;
const suite = databaseUrl ? describe : describe.skip;
let pool: Pool;

suite("BE-001 real PostgreSQL migration and integrity gates", () => {
  beforeAll(async () => {
    const parsed = new URL(databaseUrl!);
    if (decodeURIComponent(parsed.pathname.replace(/^\//, "")) !== "be001_test") {
      throw new Error("Refusing destructive integration setup: BE001_TEST_DATABASE_URL must target database be001_test.");
    }
    pool = new Pool({ connectionString: databaseUrl, max: 4 });
    await pool.query("DROP SCHEMA IF EXISTS institution_core CASCADE");
    await pool.query("DROP TABLE IF EXISTS public.banking_eos_schema_migrations");
    const ids = [
      "0001_institutional_core",
      "0002_audit_outbox",
      "0003_institutional_governance_constraints",
      "0004_temporal_history_and_overlap_guards",
    ];
    const migrations = await Promise.all(ids.map(async id => {
      const sql = await readFile(new URL(`../migrations/${id}.sql`, import.meta.url), "utf8");
      return { id, sql, checksum: createHash("sha256").update(sql, "utf8").digest("hex") };
    }));
    await runMigrations(pool, migrations);
    const roleSql = await readFile(new URL("../ops/provision-database-roles.sql", import.meta.url), "utf8");
    await pool.query(roleSql);
  }, 30_000);

  afterAll(async () => { if (pool) await pool.end(); });

  it("applies all migrations and records exact checksums", async () => {
    const result = await pool.query("SELECT migration_id, checksum FROM public.banking_eos_schema_migrations ORDER BY migration_id");
    expect(result.rows.map(row => row.migration_id)).toEqual([
      "0001_institutional_core", "0002_audit_outbox",
      "0003_institutional_governance_constraints", "0004_temporal_history_and_overlap_guards",
    ]);
    expect(result.rows.every(row => /^[a-f0-9]{64}$/.test(row.checksum))).toBe(true);
  });

  it("prevents a jurisdiction assignment from referencing another institution's legal entity", async () => {
    await pool.query(`INSERT INTO institution_core.institutions
      (id,code,legal_name,institution_type,country_code,default_currency,default_time_zone,default_locale,created_at,updated_at)
      VALUES ('tenant-a','TENANT-A','Tenant A','commercial_bank','NG','NGN','Africa/Lagos','en-NG',now(),now()),
             ('tenant-b','TENANT-B','Tenant B','commercial_bank','GB','GBP','Europe/London','en-GB',now(),now())`);
    await pool.query(`INSERT INTO institution_core.legal_entities
      (id,institution_id,registered_name,entity_type,registration_identifier,registration_authority,jurisdiction_code,status,effective_from,version,created_at,updated_at)
      VALUES ('entity-a','tenant-a','Tenant A Limited','company','A-001','Registry A','NG','active','2027-01-01',1,now(),now())`);
    await expect(pool.query(`INSERT INTO institution_core.jurisdiction_assignments
      (id,institution_id,legal_entity_id,jurisdiction_code,assignment_role,effective_from,created_at,created_by)
      VALUES ('assignment-cross','tenant-b','entity-a','NG','licensing','2027-01-01',now(),'test')`)).rejects.toMatchObject({ code: "23503" });
  });

  it("rejects overlapping effective periods for the same jurisdiction assignment key", async () => {
    await pool.query(`INSERT INTO institution_core.jurisdiction_assignments
      (id,institution_id,legal_entity_id,jurisdiction_code,assignment_role,effective_from,effective_to,created_at,created_by)
      VALUES ('assignment-1','tenant-a','entity-a','NG','licensing','2027-01-01','2027-06-30',now(),'test')`);
    await expect(pool.query(`INSERT INTO institution_core.jurisdiction_assignments
      (id,institution_id,legal_entity_id,jurisdiction_code,assignment_role,effective_from,effective_to,created_at,created_by)
      VALUES ('assignment-2','tenant-a','entity-a','NG','licensing','2027-06-01','2027-12-31',now(),'test')`)).rejects.toMatchObject({ code: "23P01" });
  });

  it("captures the prior legal-entity state and prevents revision mutation", async () => {
    await pool.query("UPDATE institution_core.legal_entities SET registered_name='Tenant A Holdings', version=2, updated_at=now() WHERE id='entity-a' AND institution_id='tenant-a'");
    const history = await pool.query("SELECT snapshot->>'registered_name' AS registered_name, version FROM institution_core.legal_entity_revisions WHERE legal_entity_id='entity-a' AND institution_id='tenant-a'");
    expect(history.rows).toHaveLength(1);
    expect(history.rows[0]).toMatchObject({ registered_name: "Tenant A Limited", version: 1 });
    await expect(pool.query("DELETE FROM institution_core.legal_entity_revisions WHERE legal_entity_id='entity-a'")).rejects.toMatchObject({ code: "55000" });
  });

  it("protects audit rows from update, delete and truncate", async () => {
    await pool.query(`INSERT INTO institution_core.audit_events
      (actor_id,institution_id,action,aggregate_id,occurred_at,correlation_id)
      VALUES ('test-actor','tenant-a','test.created','entity-a',now(),'test-correlation')`);
    await expect(pool.query("UPDATE institution_core.audit_events SET action='tampered' WHERE aggregate_id='entity-a'")).rejects.toMatchObject({ code: "55000" });
    await expect(pool.query("DELETE FROM institution_core.audit_events WHERE aggregate_id='entity-a'")).rejects.toMatchObject({ code: "55000" });
    await expect(pool.query("TRUNCATE institution_core.audit_events")).rejects.toMatchObject({ code: "55000" });
  });
});
