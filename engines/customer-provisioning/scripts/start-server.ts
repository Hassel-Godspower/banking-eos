import { Pool } from "pg";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import {
  InstitutionInstallerService, PostgresInstitutionConfigurationRegistry,
  PostgresProvisioningOperationStore, PostgresProvisioningAuditSink, PostgresProvisioningDatabase, listenInstallerServer,
  type InstallerRequestAuthenticator, type AuthorizationBoundary, type ProvisioningPgPool,
  PostgresExternalStepApprovalStore, DurableExternalStepApprovalService,
} from "../src/index.js";

const connectionString = process.env.DATABASE_URL;
const adapterPath = process.env.BANKING_EOS_BE004_ADAPTER;
if (!connectionString) throw new Error("DATABASE_URL is required.");
if (!adapterPath) throw new Error("BANKING_EOS_BE004_ADAPTER must point to the customer's BE-004 adapter module.");
const databaseRole = process.env.BANKING_EOS_DATABASE_ROLE;
if (!databaseRole || !/^[a-z_][a-z0-9_]{0,62}$/.test(databaseRole)) {
  throw new Error("BANKING_EOS_DATABASE_ROLE must name the pre-created least-privilege PostgreSQL runtime role.");
}

const parsed = new URL(connectionString);
if (!["postgres:", "postgresql:"].includes(parsed.protocol)) throw new Error("DATABASE_URL must use PostgreSQL.");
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
const fs = await import("node:fs/promises");
const ssl = sslMode === "disable" ? false : {
  rejectUnauthorized: true,
  ...(caPath ? { ca: await fs.readFile(caPath, "utf8") } : {}),
  ...(certPath ? { cert: await fs.readFile(certPath, "utf8") } : {}),
  ...(keyPath ? { key: await fs.readFile(keyPath, "utf8") } : {}),
};

const pool = new Pool({ connectionString: safeUrl.toString(), ssl, max: 10, connectionTimeoutMillis: 10000, statement_timeout: 30000 });
try {
  await pool.query("SELECT 1");
  const adapterModule = await import(pathToFileURL(resolve(process.cwd(), adapterPath)).href);
  if (typeof adapterModule.createInstallerAdapters !== "function") {
    throw new Error("BE-004 adapter module must export createInstallerAdapters({ pool }).");
  }
  const adapters = await adapterModule.createInstallerAdapters({ pool }) as {
    authenticator: InstallerRequestAuthenticator;
    authorization: AuthorizationBoundary;
  };
  if (!adapters?.authenticator?.authenticate || !adapters?.authorization?.assertAllowed) {
    throw new Error("BE-004 adapter must supply a verified bearer authenticator and authorization boundary.");
  }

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
  const db = new PostgresProvisioningDatabase(pgPool, { databaseRole });
  const operations = new PostgresProvisioningOperationStore(db);
  const audit = new PostgresProvisioningAuditSink(db);
  const service = new InstitutionInstallerService(
    new PostgresInstitutionConfigurationRegistry(db),
    operations,
    adapters.authorization,
    audit,
  );
  const approvalStore = new PostgresExternalStepApprovalStore(db);
  const externalApprovals = new DurableExternalStepApprovalService(db, operations, adapters.authorization, audit, approvalStore);
  const running = await listenInstallerServer({
    service, externalApprovals, authenticator: adapters.authenticator,
    runInInstitutionScope: (institutionId, work) => db.runInInstitutionScope(institutionId, work),
    host: process.env.BANKING_EOS_HOST ?? "127.0.0.1",
    port: process.env.PORT ? Number(process.env.PORT) : 8787,
  });
  process.stdout.write("Banking EOS installer listening on " + running.address.address + ":" + running.address.port + "\n");
  const shutdown = async () => {
    await running.close();
    await pool.end();
    process.exit(0);
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
} catch (error) {
  await pool.end();
  throw error;
}
