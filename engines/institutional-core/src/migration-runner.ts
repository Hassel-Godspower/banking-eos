import { createHash } from "node:crypto";\nimport type { PgPool } from "./postgres.js";

export interface SqlMigration {
  id: string;
  checksum: string;
  sql: string;
}

/**
 * Applies ordered, immutable SQL migrations. The caller supplies the migration
 * manifest so bundlers and customer installers can choose their own asset loader.
 * Checksums must be generated from the exact migration bytes at build time.
 */
export async function runMigrations(pool: PgPool, migrations: readonly SqlMigration[]): Promise<void> {
  const seen = new Set<string>();
  let previousId = "";
  for (const migration of migrations) {
    if (!/^[0-9]{4}_[a-z0-9_]+$/.test(migration.id)) throw new Error(`Invalid migration id: ${migration.id}`);
    if (seen.has(migration.id) || (previousId && migration.id <= previousId)) throw new Error("Migrations must have unique IDs in strictly ascending order.");
    if (!/^[a-f0-9]{64}$/i.test(migration.checksum)) throw new Error(`Migration ${migration.id} must provide a SHA-256 checksum.`);\n    const actualChecksum = createHash("sha256").update(migration.sql, "utf8").digest("hex");\n    if (actualChecksum.toLowerCase() !== migration.checksum.toLowerCase()) throw new Error(`Migration ${migration.id} checksum does not match its SQL contents.`);
    seen.add(migration.id);
    previousId = migration.id;
  }
  const client = await pool.connect();
  try {
    await client.query("SELECT pg_advisory_lock(hashtext('banking-eos:be-001:migrations'))");
    await client.query(`CREATE TABLE IF NOT EXISTS public.banking_eos_schema_migrations (
      migration_id text PRIMARY KEY,
      checksum text NOT NULL,
      applied_at timestamptz NOT NULL DEFAULT now()
    )`);
    for (const migration of migrations) {
      const existing = await client.query<{ checksum: string }>(
        "SELECT checksum FROM public.banking_eos_schema_migrations WHERE migration_id=$1",
        [migration.id],
      );
      if (existing.rows[0]) {
        if (existing.rows[0].checksum !== migration.checksum) {
          throw new Error(`Applied migration ${migration.id} has changed checksum; create a new migration instead.`);
        }
        continue;
      }
      await client.query("BEGIN");
      try {
        await client.query(migration.sql);
        await client.query(
          "INSERT INTO public.banking_eos_schema_migrations (migration_id,checksum) VALUES ($1,$2)",
          [migration.id,migration.checksum],
        );
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      }
    }
  } finally {
    try { await client.query("SELECT pg_advisory_unlock(hashtext('banking-eos:be-001:migrations'))"); }
    finally { client.release(); }
  }
}
