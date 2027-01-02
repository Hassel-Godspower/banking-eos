#!/usr/bin/env node
import { readFile, readdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import pg from "pg";

const { Pool } = pg;
const here = dirname(fileURLToPath(import.meta.url));
const packageRoot = resolve(here, "..");
const repoRoot = resolve(packageRoot, "../..");

function fail(message) {
  process.stderr.write(message + "\n");
  process.exitCode = 1;
}

async function migrations(directory, scope) {
  const names = (await readdir(directory)).filter((name) => /^\d{4}_[a-z0-9_]+\.sql$/.test(name)).sort();
  const output = [];
  for (const name of names) {
    const sql = await readFile(resolve(directory, name), "utf8");
    output.push({
      scope,
      id: name.slice(0, -4),
      checksum: createHash("sha256").update(sql, "utf8").digest("hex"),
      sql,
    });
  }
  return output;
}

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  fail("DATABASE_URL is required. Supply a customer-managed PostgreSQL connection string through the environment.");
} else {
  let parsed;
  try { parsed = new URL(connectionString); }
  catch { fail("DATABASE_URL must be a valid PostgreSQL URL."); }
  if (parsed && !["postgres:", "postgresql:"].includes(parsed.protocol)) fail("DATABASE_URL must use the postgres or postgresql scheme.");
  if (parsed && !parsed.hostname) fail("DATABASE_URL must include a database host.");
  if (parsed && process.env.PGSSLMODE === "disable" && !["localhost", "127.0.0.1", "::1"].includes(parsed.hostname)) {
    fail("TLS cannot be disabled for a non-loopback database host.");
  }

  if (!process.exitCode) {
    const local = ["localhost", "127.0.0.1", "::1"].includes(parsed.hostname);
    const urlMode = parsed.searchParams.get("sslmode");
    const sslMode = process.env.PGSSLMODE ?? urlMode ?? (local ? "disable" : "verify-full");
    if (!["disable", "require", "verify-ca", "verify-full"].includes(sslMode)) throw new Error("Use PGSSLMODE=disable only for loopback, or require/verify-ca/verify-full for TLS.");
    if (!local && sslMode === "disable") throw new Error("TLS cannot be disabled for a non-loopback database host.");
    const caPath = process.env.PGSSLROOTCERT ?? parsed.searchParams.get("sslrootcert");
    const certPath = process.env.PGSSLCERT ?? parsed.searchParams.get("sslcert");
    const keyPath = process.env.PGSSLKEY ?? parsed.searchParams.get("sslkey");
    if (sslMode === "disable" && (caPath || certPath || keyPath)) throw new Error("Client TLS certificate options cannot be combined with PGSSLMODE=disable.");
    const safeUrl = new URL(connectionString);
    for (const key of ["sslmode", "sslrootcert", "sslcert", "sslkey"]) safeUrl.searchParams.delete(key);
    const ssl = sslMode === "disable" ? false : {
      rejectUnauthorized: true,
      ...(caPath ? { ca: await readFile(caPath, "utf8") } : {}),
      ...(certPath ? { cert: await readFile(certPath, "utf8") } : {}),
      ...(keyPath ? { key: await readFile(keyPath, "utf8") } : {}),
    };
    const pool = new Pool({ connectionString: safeUrl.toString(), ssl, max: 2, connectionTimeoutMillis: 10000, statement_timeout: 30000 });
    let client;
    try {
      client = await pool.connect();
      const version = await client.query("SHOW server_version_num");
      if (Number(version.rows[0].server_version_num) < 140000) throw new Error("PostgreSQL 14 or newer is required.");
      await client.query("SELECT pg_advisory_lock(hashtext('banking-eos:customer-installer:migrations'))");
      await client.query(`CREATE TABLE IF NOT EXISTS public.banking_eos_customer_migrations (
        scope text NOT NULL,
        migration_id text NOT NULL,
        checksum char(64) NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (scope, migration_id)
      )`);
      const all = [
        ...(await migrations(resolve(repoRoot, "engines/institutional-core/migrations"), "institutional-core")),
        ...(await migrations(resolve(packageRoot, "migrations"), "customer-provisioning")),
      ];
      for (const migration of all) {
        const existing = await client.query(
          "SELECT btrim(checksum) AS checksum FROM public.banking_eos_customer_migrations WHERE scope=$1 AND migration_id=$2",
          [migration.scope, migration.id],
        );
        if (existing.rows[0]) {
          if (existing.rows[0].checksum !== migration.checksum) throw new Error(`Applied migration ${migration.scope}/${migration.id} has changed. Create a new migration; do not edit an applied migration.`);
          process.stdout.write(`UNCHANGED ${migration.scope}/${migration.id}\n`);
          continue;
        }
        await client.query("BEGIN");
        try {
          await client.query(migration.sql);
          await client.query(
            "INSERT INTO public.banking_eos_customer_migrations (scope,migration_id,checksum) VALUES ($1,$2,$3)",
            [migration.scope, migration.id, migration.checksum],
          );
          await client.query("COMMIT");
          process.stdout.write(`APPLIED ${migration.scope}/${migration.id}\n`);
        } catch (error) {
          await client.query("ROLLBACK");
          throw error;
        }
      }
      process.stdout.write("Banking EOS customer database installation completed. No institution has been created and no external system was changed.\n");
    } catch (error) {
      fail(error instanceof Error ? error.message : "Database installation failed.");
    } finally {
      if (client) {
        try { await client.query("SELECT pg_advisory_unlock(hashtext('banking-eos:customer-installer:migrations'))"); }
        catch { /* connection close releases the advisory lock */ }
        client.release();
      }
      await pool.end();
    }
  }
}
