#!/usr/bin/env node
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { Pool } from "pg";
import {
  PostgresProvisioningDatabase, PostgresProvisioningOperationStore, PostgresProvisioningAuditSink,
  PostgresInstitutionConfigurationRegistry, LocalInstitutionProvisioningHandlers,
  ProvisioningOrchestrator, ProvisioningExecutionService, RegisteredProvisioningStepExecutor,
  type AuthorizationBoundary, type AuditContext, type ExternalStepApprovalResolver,
  type ProvisioningStepHandler, type ProvisioningPgPool,
} from "../src/index.js";

const connectionString = process.env.DATABASE_URL;
const adapterPath = process.env.BANKING_EOS_BE004_ADAPTER;
const institutionId = process.env.BANKING_EOS_INSTITUTION_ID;
const operationId = process.env.BANKING_EOS_OPERATION_ID;
if (!connectionString || !adapterPath || !institutionId || !operationId) {
  throw new Error("DATABASE_URL, BANKING_EOS_BE004_ADAPTER, BANKING_EOS_INSTITUTION_ID and BANKING_EOS_OPERATION_ID are required.");
}
if (!/^[A-Za-z0-9_-]{1,128}$/.test(institutionId) || !/^[A-Za-z0-9_-]{8,128}$/.test(operationId)) {
  throw new Error("Institution or operation identifier has an invalid format.");
}
const parsed = new URL(connectionString);
if (!["postgres:", "postgresql:"].includes(parsed.protocol)) throw new Error("DATABASE_URL must use PostgreSQL.");
const local = ["localhost", "127.0.0.1", "::1"].includes(parsed.hostname);
const sslMode = process.env.PGSSLMODE ?? parsed.searchParams.get("sslmode") ?? (local ? "disable" : "verify-full");
if (!["disable", "require", "verify-ca", "verify-full"].includes(sslMode) || (!local && sslMode === "disable")) {
  throw new Error("A remote PostgreSQL connection requires TLS; use disable only for loopback.");
}
const fs = await import("node:fs/promises");
const caPath = process.env.PGSSLROOTCERT ?? parsed.searchParams.get("sslrootcert");
const certPath = process.env.PGSSLCERT ?? parsed.searchParams.get("sslcert");
const keyPath = process.env.PGSSLKEY ?? parsed.searchParams.get("sslkey");
if (sslMode === "disable" && (caPath || certPath || keyPath)) throw new Error("TLS certificate options cannot be combined with sslmode=disable.");
const safeUrl = new URL(connectionString);
for (const key of ["sslmode", "sslrootcert", "sslcert", "sslkey"]) safeUrl.searchParams.delete(key);
const ssl = sslMode === "disable" ? false : {
  rejectUnauthorized: true,
  ...(caPath ? { ca: await fs.readFile(caPath, "utf8") } : {}),
  ...(certPath ? { cert: await fs.readFile(certPath, "utf8") } : {}),
  ...(keyPath ? { key: await fs.readFile(keyPath, "utf8") } : {}),
};
const databaseRole = process.env.BANKING_EOS_DATABASE_ROLE;
if (!databaseRole || !/^[a-z_][a-z0-9_]{0,62}$/.test(databaseRole)) {
  throw new Error("BANKING_EOS_DATABASE_ROLE must name the pre-created least-privilege PostgreSQL runtime role.");
}

const pool = new Pool({ connectionString: safeUrl.toString(), ssl, max: 4, connectionTimeoutMillis: 10000, statement_timeout: 30000 });
try {
  await pool.query("SELECT 1");
  const adapterModule = await import(pathToFileURL(resolve(process.cwd(), adapterPath)).href);
  if (typeof adapterModule.createProvisioningWorkerAdapters !== "function") {
    throw new Error("BE-004 adapter must export createProvisioningWorkerAdapters({ pool }).");
  }
  const adapters = await adapterModule.createProvisioningWorkerAdapters({ pool }) as {
    authorization: AuthorizationBoundary;
    approvals: ExternalStepApprovalResolver;
    handlers?: ProvisioningStepHandler[];
    createWorkerContext(input: { institutionId: string; operationId: string }): Promise<AuditContext>;
  };
  if (!adapters?.authorization?.assertAllowed || !adapters?.approvals?.getApprovedStepIds ||
      !Array.isArray(adapters.handlers ?? []) || typeof adapters.createWorkerContext !== "function") {
    throw new Error("Worker adapter must provide BE-004 authorization, durable approvals, registered handlers and trusted worker context.");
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
  const localHandlers = new LocalInstitutionProvisioningHandlers(db, new PostgresInstitutionConfigurationRegistry(db)).handlers();
  const executor = new RegisteredProvisioningStepExecutor([...localHandlers, ...(adapters.handlers ?? [])]);
  const orchestrator = new ProvisioningOrchestrator(operations, executor);
  const service = new ProvisioningExecutionService(operations, adapters.authorization, adapters.approvals, orchestrator, audit);
  const workerContext = await adapters.createWorkerContext({ institutionId, operationId });
  if (workerContext.institutionId !== institutionId || !workerContext.actorId.trim() ||
      !workerContext.correlationId.trim() || !Number.isFinite(Date.parse(workerContext.occurredAt))) {
    throw new Error("BE-004 adapter returned an invalid trusted worker context.");
  }
  const result = await db.runInInstitutionScopePerQuery(institutionId, () =>
    service.execute(workerContext, institutionId, operationId, "worker-" + randomUUID()));
  process.stdout.write(JSON.stringify({
    operationId: result.operationId, state: result.state,
    completedStepIds: result.completedStepIds, skippedStepIds: result.skippedStepIds,
    blockedStepId: result.blockedStepId ?? null, errorCode: result.errorCode ?? null,
  }) + "\n");
  if (result.state !== "ready") process.exitCode = 2;
} finally {
  await pool.end();
}
